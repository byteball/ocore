const path = require('path');
const shell = require('child_process').execSync;

process.env.devnet = 1;
const constants = require("../constants.js");
const objectHash = require("../object_hash.js");
const objectLength = require("../object_length.js");
const desktop_app = require('../desktop_app.js');
const dst_dir = __dirname + '/.testdata-' + path.basename(__filename);
desktop_app.getAppDataDir = () => dst_dir;
shell('rm -rf ' + dst_dir);

const storage = require('../storage.js');
const validation = require('../validation.js');
const test = require('ava');

// a unit whose only message is temp_data with a negative data_length chosen such that the total payload size is exactly 0
function composeZeroPayloadUnit() {
	const payload = { data_length: 1, data_hash: 'a'.repeat(44) };
	const message = { app: 'temp_data', payload_location: 'inline', payload_hash: '-'.repeat(44), payload };
	const objUnit = {
		version: constants.version,
		alt: constants.alt,
		timestamp: 1700000000,
		messages: [message],
		authors: [{ address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT', authentifiers: { r: '-'.repeat(88) } }],
		parent_units: [constants.GENESIS_UNIT],
		last_ball: 'b'.repeat(44),
		last_ball_unit: constants.GENESIS_UNIT,
	};
	const getSize = data_length => {
		payload.data_length = data_length;
		return objectLength.getTotalPayloadSize(objUnit);
	};
	let data_length = 0;
	while (getSize(data_length) > 0)
		data_length--;
	message.payload_hash = objectHash.getBase64Hash(payload, true);
	objUnit.headers_commission = objectLength.getHeadersSize(objUnit);
	objUnit.payload_commission = objectLength.getTotalPayloadSize(objUnit);
	objUnit.unit = objectHash.getUnitHash(objUnit);
	return objUnit;
}

test('the payload size of a unit can be driven to 0 by a negative data_length', t => {
	const objUnit = composeZeroPayloadUnit();
	t.true(objUnit.messages[0].payload.data_length < 0);
	t.is(objUnit.payload_commission, 0);
});

test('a unit with zero payload commission is rejected before the oversize fee is calculated', t => {
	const objUnit = composeZeroPayloadUnit();
	let joint_error;
	const unexpected = name => err => t.fail(name + ': ' + err);
	validation.validate({ unit: objUnit }, {
		ifJointError: err => joint_error = err,
		ifUnitError: unexpected('unit error'),
		ifTransientError: unexpected('transient error'),
		ifNeedHashTree: unexpected('need hash tree'),
		ifNeedParentUnits: unexpected('need parent units'),
		ifOk: unexpected('ok'),
		ifOkUnsigned: unexpected('ok unsigned'),
	});
	t.regex(joint_error, /^payload commission must be positive, found 0/);
});

test('getOversizeFee does not take zero commissions for missing ones', t => {
	const saved_threshold_sizes = storage.systemVars.threshold_size;
	storage.systemVars.threshold_size = [{ vote_count_mci: -1, value: 10000 }];
	try {
		t.is(storage.getOversizeFee({ headers_commission: 300, payload_commission: 0, messages: [] }, 1), 0);
		t.is(storage.getOversizeFee(composeZeroPayloadUnit(), 1), 0);
		t.throws(() => storage.getOversizeFee({ headers_commission: 300, messages: [] }, 1), /no headers or payload commission/);
		t.throws(() => storage.getOversizeFee({ payload_commission: 300, messages: [] }, 1), /no headers or payload commission/);
	}
	finally {
		storage.systemVars.threshold_size = saved_threshold_sizes;
	}
});
