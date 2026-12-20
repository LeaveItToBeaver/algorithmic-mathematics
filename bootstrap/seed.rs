//! Trusted, intentionally small stage 0. Only accepts the subset used by compiler.am.
//! Built directly with rustc, so bootstrapping needs no crates or network.
mod lexer;
#[allow(dead_code)]
mod token;

use std::{env, fs, path::PathBuf};
use token::Token;

struct Seed<'a> {
    words: Vec<&'a str>,
    pos: usize,
}

impl<'a> Seed<'a> {
    fn peek(&self) -> &'a str {
        self.words.get(self.pos).copied().unwrap_or("")
    }

    fn next(&mut self) -> &'a str {
        let word = self.peek();
        assert!(!word.is_empty(), "unexpected end of bootstrap source");
        self.pos += 1;
        word
    }

    fn eat(&mut self, word: &str) -> bool {
        if self.peek() != word {
            return false;
        }
        self.pos += 1;
        true
    }

    fn expect(&mut self, word: &str) {
        assert_eq!(self.next(), word, "bootstrap token {}", self.pos);
    }

    fn annotation(&mut self, prefix: &str) {
        if self.eat(prefix) {
            self.next();
        }
    }

    fn names(&mut self, end: &str) -> String {
        let mut names = Vec::new();
        while !self.eat(end) {
            self.eat("let"); // explicit mutable record field
            names.push(format!("am_{}", self.next()));
            self.annotation(":");
            if self.eat(end) {
                break;
            }
            self.expect(",");
        }
        names.join(",")
    }

    // The seed subset requires parentheses around tests and uses only JS-compatible
    // operators, literals and control flow. Only feed this trusted compiler sources.
    fn body(&mut self) {
        self.expect("{");
        println!("{{");
        let mut depth = 1;
        while depth > 0 {
            let token = self.next();
            match token {
                "const" | "let" => {
                    let kind = token;
                    print!("{kind} am_{} ", self.next());
                    self.annotation(":");
                }
                "{" => {
                    depth += 1;
                    println!("{{");
                }
                "}" => {
                    depth -= 1;
                    println!("}}");
                }
                "==" => print!(" === "),
                "!=" => print!(" !== "),
                ";" => println!(";"),
                "if" | "else" | "while" | "return" | "true" | "false" => print!("{token} "),
                s if s.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_') => {
                    print!("am_{s} ")
                }
                s => print!("{s} "),
            }
        }
    }

    fn compile(&mut self) {
        while !self.peek().is_empty() {
            if self.eat("record") {
                let name = self.next();
                self.expect("(");
                let fields = self.names(")");
                self.expect(";");
                println!(
                    "function am_{name}({fields}) {{return Object.seal({{$type:'{name}',{fields}}});}}"
                );
            } else {
                self.expect("function");
                let name = self.next();
                self.expect("(");
                let args = self.names(")");
                self.annotation(":");
                print!("function am_{name}({args}) ");
                self.body();
            }
        }
    }
}

fn tokens(src: &str) -> Seed<'_> {
    let words = lexer::lex(src)
        .into_iter()
        .map(|t| {
            if let Token::Error(e) = t.tok {
                panic!("{e} at byte {}", t.span.start);
            }
            &src[t.span.start..t.span.end]
        })
        .collect();
    Seed { words, pos: 0 }
}

fn main() {
    let path = PathBuf::from(env::args().nth(1).expect("seed compiler.am"));
    let src = fs::read_to_string(&path).expect("read compiler");
    let mut root = tokens(&src);
    // The trusted seed only needs the part list, never module resolution.
    // `part frontend.Lexer;` names frontend/Lexer.am beside the root file.
    while root.eat("part") {
        let mut relative = PathBuf::new();
        loop {
            let id = root.next();
            assert!(id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_'));
            relative.push(id);
            if !root.eat(".") {
                break;
            }
        }
        root.expect(";");
        relative.set_extension("am");
        let file = path.parent().map_or(relative.clone(), |dir| dir.join(&relative));
        let part = fs::read_to_string(&file).unwrap_or_else(|e| panic!("{}: {e}", file.display()));
        tokens(&part).compile();
    }
    root.compile();
    println!("am_main();");
}
