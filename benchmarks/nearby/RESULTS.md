# Nearby pairs measurements · 2026-12-21

Each result shows **p50 / p95 / p99 in ms · peak RSS in MiB**. Each case has 100 timed ticks across five repeating scenes. Counts show the minimum and maximum pairs over those scenes. Every distinct input and ordered result matched the independent all-pairs scan before timing.

Linux x86-64, AMD EPYC 9V74, Node 24.24.0 and the standard static SDK. The [method and commands](../README.md#nearby-pairs) describe what each measurement includes. A shared worker also ran compiler tests during parts of these measurements. Tails reflect substantial contention. Avoid inferring small differences or attributing changes between runs solely to the result shape.

## Ordered pairs

Builds took 743 ms for checked Node, 792 ms for trusted Node and 282 ms for checked Linux. Handwritten JS ran directly.

### Uniform

| Bodies | Pairs per tick | Checked Node | Trusted Node | Checked Linux | JS grid |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 256 | 68–100 | 1.86 / 8.18 / 25.02 · 58.2 | 1.76 / 8.41 / 16.69 · 58.8 | 6.96 / 13.77 / 23.98 · 7.8 | 0.17 / 2.40 / 4.40 · 45.5 |
| 512 | 66–301 | 3.42 / 9.94 / 25.89 · 58.9 | 1.30 / 7.55 / 10.39 · 54.5 | 12.60 / 24.84 / 38.64 · 7.8 | 0.31 / 1.95 / 3.17 · 49.9 |
| 1,024 | 320–705 | 12.91 / 22.14 / 33.61 · 67.7 | 3.47 / 9.68 / 11.23 · 64.3 | 29.35 / 45.70 / 88.47 · 7.8 | 0.48 / 2.52 / 4.84 · 50.7 |
| 2,048 | 152–1,423 | 49.58 / 122.29 / 171.75 · 83.9 | 6.79 / 18.51 / 27.47 · 82.4 | 68.32 / 153.36 / 256.85 · 7.8 | 1.35 / 7.67 / 15.26 · 59.7 |
| 4,096 | 1,152–2,460 | 199.40 / 791.24 / 948.05 · 126.9 | 31.10 / 73.15 / 93.19 · 121.9 | 307.83 / 650.32 / 975.36 · 7.8 | 2.70 / 14.43 / 22.71 · 77.8 |

### Clustered

| Bodies | Pairs per tick | Checked Node | Trusted Node | Checked Linux | JS grid |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 256 | 910–1,212 | 6.27 / 27.11 / 48.10 · 86.3 | 4.11 / 18.48 / 25.62 · 63.6 | 11.71 / 23.92 / 30.82 · 7.8 | 0.29 / 6.04 / 14.62 · 49.4 |
| 512 | 2,010–2,411 | 17.86 / 43.83 / 71.10 · 125.4 | 6.86 / 37.72 / 70.55 · 83.2 | 20.65 / 33.17 / 41.72 · 7.8 | 0.49 / 5.25 / 7.25 · 57.8 |
| 1,024 | 3,736–4,679 | 39.15 / 86.48 / 134.21 · 187.7 | 21.57 / 63.31 / 72.88 · 128.0 | 46.73 / 104.02 / 209.29 · 7.8 | 1.65 / 10.42 / 14.76 · 77.7 |
| 2,048 | 7,571–9,101 | 96.46 / 220.18 / 299.86 · 377.4 | 59.87 / 217.61 / 360.97 · 236.0 | 111.72 / 252.49 / 501.18 · 7.8 | 3.19 / 13.33 / 17.40 · 78.2 |
| 4,096 | 15,910–20,599 | 677.83 / 1609.22 / 2131.91 · 447.1 | 100.29 / 577.25 / 1780.83 · 328.5 | 642.14 / 1506.85 / 1735.38 · 13.1 | 20.64 / 179.61 / 412.37 · 197.6 |

## Flat indices

Builds took 1168 ms for checked Node, 2151 ms for trusted Node and 247 ms for checked Linux. Handwritten JS ran directly.

### Uniform

| Bodies | Pairs per tick | Checked Node | Trusted Node | Checked Linux | JS grid |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 256 | 68–100 | 1.76 / 5.37 / 6.00 · 54.1 | 1.75 / 12.47 / 27.61 · 54.3 | 6.21 / 11.53 / 17.63 · 7.8 | 0.18 / 3.19 / 5.49 · 46.2 |
| 512 | 66–301 | 5.13 / 16.34 / 19.43 · 54.6 | 2.42 / 15.62 / 25.51 · 54.0 | 14.79 / 32.08 / 58.35 · 7.8 | 0.32 / 2.09 / 2.99 · 50.7 |
| 1,024 | 320–705 | 17.53 / 38.70 / 62.44 · 65.4 | 4.53 / 14.09 / 20.18 · 68.5 | 54.53 / 102.65 / 126.87 · 7.8 | 0.52 / 6.63 / 14.83 · 49.8 |
| 2,048 | 152–1,423 | 89.03 / 175.55 / 282.34 · 84.9 | 12.98 / 46.31 / 75.36 · 82.5 | 124.95 / 300.41 / 886.68 · 7.8 | 2.45 / 10.04 / 26.66 · 59.0 |
| 4,096 | 1,152–2,460 | 181.94 / 326.34 / 485.19 · 110.0 | 12.43 / 25.95 / 65.87 · 86.4 | 275.55 / 544.23 / 797.74 · 7.8 | 4.00 / 13.65 / 23.81 · 78.2 |

### Clustered

| Bodies | Pairs per tick | Checked Node | Trusted Node | Checked Linux | JS grid |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 256 | 910–1,212 | 4.92 / 16.65 / 27.74 · 65.9 | 3.25 / 13.81 / 21.04 · 56.8 | 23.89 / 76.23 / 140.55 · 7.8 | 0.37 / 6.03 / 7.59 · 50.6 |
| 512 | 2,010–2,411 | 13.79 / 28.88 / 46.29 · 85.4 | 2.53 / 3.64 / 7.32 · 64.3 | 33.76 / 58.09 / 98.41 · 7.8 | 0.51 / 1.94 / 3.64 · 50.6 |
| 1,024 | 3,736–4,679 | 49.07 / 129.96 / 237.45 · 103.4 | 12.48 / 43.19 / 65.28 · 80.4 | 85.94 / 306.64 / 357.61 · 7.8 | 1.56 / 8.62 / 16.59 · 58.7 |
| 2,048 | 7,571–9,101 | 55.54 / 161.58 / 218.93 · 170.7 | 11.75 / 22.90 / 29.32 · 149.7 | 117.71 / 215.75 / 351.96 · 7.8 | 4.61 / 14.68 / 28.69 · 81.9 |
| 4,096 | 15,910–20,599 | 569.49 / 1131.33 / 1290.75 · 251.4 | 24.68 / 72.10 / 95.82 · 221.8 | 582.43 / 1391.80 / 1976.08 · 7.8 | 7.67 / 47.78 / 71.15 · 106.9 |

## Reading the results

The 50 preflight scenes produced 182,944 ordered pairs for each target and shape. The two runs then timed 8,000 queries in total. On the 4,096-body clustered scene, checked Node peaked at 447.1 MiB for rows and 251.4 MiB for flat indices. At 1,024 clustered bodies the checked Linux medians went in the opposite direction for speed, from 46.73 ms for rows to 85.94 ms for flat indices. Repeat the comparison under controlled load before changing the public result.

The checked path still visits 8,386,560 candidate pairs at 4,096 bodies in addition to building and querying the grid. Even the flat checked medians at that size exceed a 16.67 ms tick budget on this worker. Trusted Node and handwritten JS skip the independent check during the timed query.
