const { test } = require("node:test");
const assert = require("node:assert/strict");
const PositionUtil = require("./position_util");

test('can truncate string position to provided decimal places', () => {
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("12.3456789", 0), "12");
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("12.3456789", 1), "12.3");
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("12.3456789", 2), "12.34");
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("12.3456789", 3), "12.345");
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("12.3456789", 4), "12.3456");
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("12.3456789", 5), "12.34567");
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("12.3456789", 6), "12.345678");
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("12.3456789", 7), "12.3456789");
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("12.3", 7), "12.3");
    assert.strictEqual(PositionUtil.truncateDecimalPlaces(null, 2), null);
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("", 2), "");
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("12", 2), "12");
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("123", 2), "123");
    assert.strictEqual(PositionUtil.truncateDecimalPlaces("1234.", 2), "1234");
});

test('can set integer position precision to provided bits', () => {

    // these tests are using the auckland sky tower position
    // auckland sky tower: -36.84844007222091, 174.76221115261924
    // the outputs we are expecting, are the same values returned by the code in the meshtastic firmware
    // https://github.com/meshtastic/firmware/blob/0a93261c0646f93aea518cc0599e547e9dc0e997/src/modules/PositionModule.cpp#L187

    // set precision to 32 bits (within 0 meters)
    // -36.8484400, 174.7622111 -> -36.8484400, 174.7622111
    assert.strictEqual(PositionUtil.setPositionPrecision(-368484400, 32), -368484400);
    assert.strictEqual(PositionUtil.setPositionPrecision(1747622111, 32), 1747622111);

    // set precision to 16 bits (within ~364 meters)
    // -36.8484400, 174.7622111 -> -36.8476160, 174.7615744
    assert.strictEqual(PositionUtil.setPositionPrecision(-368484400, 16), -368476160);
    assert.strictEqual(PositionUtil.setPositionPrecision(1747622111, 16), 1747615744);

    // set precision to 13 bits (within ~2.9 kilometers)
    // -36.8484400, 174.7622111 -> -36.8312320, 174.7714048
    assert.strictEqual(PositionUtil.setPositionPrecision(-368484400, 13), -368312320);
    assert.strictEqual(PositionUtil.setPositionPrecision(1747622111, 13), 1747714048);

    // set precision to 11 bits (within ~11.6 kilometers)
    // -36.8484400, 174.7622111 -> -36.8050176, 174.7976192
    assert.strictEqual(PositionUtil.setPositionPrecision(-368484400, 11), -368050176);
    assert.strictEqual(PositionUtil.setPositionPrecision(1747622111, 11), 1747976192);

});
