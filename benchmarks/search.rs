fn main() {
    let data: Vec<i64> = (0..512).map(|i| i / 2).collect();
    let mut state: i64 = 7;
    let mut checksum: i64 = 0;
    for _ in 0..100_000 {
        state = state * 16807 % 2147483647;
        let needle = state % 512;
        let pos = data.partition_point(|v| *v < needle);
        checksum += if data.get(pos) == Some(&needle) { pos as i64 } else { -1 };
    }
    println!("{checksum}");
}
