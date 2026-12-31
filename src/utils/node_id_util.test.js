const { test } = require("node:test");
const assert = require("node:assert/strict");
const NodeIdUtil = require("./node_id_util");

test('can convert hex id to numeric id', () => {
    assert.strictEqual(NodeIdUtil.convertToNumeric("!FFFFFFFF"), BigInt(4294967295));
});

test('can convert numeric id to numeric id', () => {
    assert.strictEqual(NodeIdUtil.convertToNumeric(4294967295), BigInt(4294967295));
});
