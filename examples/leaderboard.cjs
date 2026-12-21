"use strict";
// ./am library std/Ranking.am ./ranking.cjs
// node examples/leaderboard.cjs ./ranking.cjs 2 < examples/feed.ndjson
const fs = require("node:fs");
const path = require("node:path");

function leaderboard(ranking, items, count) {
    // Capture the two fields together. A live feed can update its originals
    // immediately after this call without changing the displayed leaderboard.
    const rows = items.map(({id, score}) => {
        if (typeof id !== "string") throw new TypeError("expected a string id");
        return Object.freeze({id, score});
    });
    const result = ranking.select(rows.map(row => row.score), count);
    if (!result.ok) throw new RangeError(result.error);
    return Object.freeze(result.value.map(index => rows[index]));
}
module.exports = leaderboard;

if (require.main === module) {
    try {
        const ranking = require(path.resolve(process.argv[2]));
        const rows = fs.readFileSync(0, "utf8").split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
        console.log(JSON.stringify(leaderboard(ranking, rows, Number(process.argv[3]))));
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
