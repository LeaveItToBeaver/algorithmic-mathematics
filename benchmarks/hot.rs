use std::{hint::black_box, time::Instant};

// This baseline assumes ordered input. Build a fresh collection in each batch.
fn batch(mut state: i64, repeated: bool) -> i64 {
    let step = if repeated { 1 } else { 390 };
    let data: Vec<i64> = (0..512).map(|i| (i / 2) * step).collect();
    let mut checksum = 0;
    for _ in 0..100_000 {
        state = if repeated {
            state * 16807 % 2147483647
        } else {
            (state + 7919) % 100_000
        };
        let key = if repeated { state % 512 } else { state };
        let pos = data.partition_point(|v| *v < key);
        checksum += if data.get(pos) == Some(&key) {
            pos as i64
        } else {
            -1
        };
    }
    checksum
}

fn main() {
    let args: Vec<i64> = std::env::args()
        .skip(1)
        .map(|s| s.parse().unwrap())
        .collect();
    let [warmups, rounds, repeated, unique] = args[..] else {
        panic!("missing benchmark parameters")
    };
    for (repeat, expected) in [(true, repeated), (false, unique)] {
        let mut times = Vec::new();
        for i in -warmups..rounds {
            let start = Instant::now();
            let actual = black_box(batch(black_box(7), repeat));
            let elapsed = start.elapsed();
            assert_eq!(actual, expected);
            if i >= 0 {
                times.push(elapsed);
            }
        }
        times.sort();
        println!("{:.3}", times[times.len() / 2].as_secs_f64() * 1000.0);
    }
}
