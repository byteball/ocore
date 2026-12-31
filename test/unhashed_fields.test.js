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

const validation = require('../validation.js');
const test = require('ava');

const address = 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT';

function composeUnit(extra_message) {
	const payment = {
		inputs: [{ unit: constants.GENESIS_UNIT, message_index: 0, output_index: 0 }],
		outputs: [{ address, amount: 1000 }],
	};
	const data = { note: 'n' };
	const messages = [
		{ app: 'payment', payload_location: 'inline', payload_hash: objectHash.getBase64Hash(payment, true), payload: payment },
		{ app: 'data', payload_location: 'inline', payload_hash: objectHash.getBase64Hash(data, true), payload: data },
	];
	if (extra_message)
		messages.push(extra_message);
	const objUnit = {
		version: constants.version,
		alt: constants.alt,
		timestamp: 1700000000,
		messages,
		authors: [{ address, authentifiers: { r: '-'.repeat(88) } }],
		parent_units: [constants.GENESIS_UNIT],
		last_ball: 'b'.repeat(44),
		last_ball_unit: constants.GENESIS_UNIT,
	};
	objUnit.headers_commission = objectLength.getHeadersSize(objUnit);
	objUnit.payload_commission = objectLength.getTotalPayloadSize(objUnit);
	objUnit.unit = objectHash.getUnitHash(objUnit);
	return objUnit;
}

// a copy with the same unit hash and signatures but a different payload_uri in one of the messages
function tamper(objUnit, message_index, payload_uri) {
	const copy = JSON.parse(JSON.stringify(objUnit));
	copy.messages[message_index].payload_uri = payload_uri;
	copy.payload_commission = objectLength.getTotalPayloadSize(copy);
	return copy;
}

// returns the error only if it is reported synchronously, i.e. before the size and balance checks
function getEarlyError(objUnit) {
	let result = {};
	const set = type => error => result = { type, error };
	validation.validate({ unit: objUnit }, {
		ifJointError: set('joint'),
		ifUnitError: set('unit'),
		ifTransientError: set('transient'),
		ifNeedHashTree: set('need hash tree'),
		ifNeedParentUnits: set('need parent units'),
		ifOk: set('ok'),
		ifOkUnsigned: set('ok unsigned'),
	});
	return result;
}

const uri = 'https://example.com/payload';
const composeUnitWithUri = () => composeUnit({ app: 'text', payload_location: 'uri', payload_hash: 'a'.repeat(44), payload_uri: uri, payload_uri_hash: objectHash.getBase64Hash(uri) });

test('payload_uri does not affect the unit hash', t => {
	const objUnit = composeUnit();
	for (let payload_uri of ['x', 'x'.repeat(5e6)])
		for (let message_index of [0, 1]) {
			const copy = tamper(objUnit, message_index, payload_uri);
			t.is(objectHash.getUnitHash(copy), objUnit.unit);
			t.deepEqual(objectHash.getUnitHashToSign(copy), objectHash.getUnitHashToSign(objUnit));
			t.not(copy.payload_commission, objUnit.payload_commission);
		}
	const objUnitWithUri = composeUnitWithUri();
	t.is(objectHash.getUnitHash(tamper(objUnitWithUri, 2, 'x'.repeat(5e6))), objUnitWithUri.unit);
});

test('the untampered units pass the early checks', t => {
	t.deepEqual(getEarlyError(composeUnit()), {});
	t.deepEqual(getEarlyError(composeUnitWithUri()), {});
});

test('payload_uri added to an inline message is a joint error, never a unit error', t => {
	const objUnit = composeUnit();
	for (let payload_uri of ['x', 'x'.repeat(5e6), 1, null])
		for (let message_index of [0, 1])
			t.deepEqual(getEarlyError(tamper(objUnit, message_index, payload_uri)), { type: 'joint', error: 'must not contain payload_uri' });
});

test('payload_uri changed in a uri message is a joint error, never a unit error', t => {
	const objUnit = composeUnitWithUri();
	t.deepEqual(getEarlyError(tamper(objUnit, 2, 'x'.repeat(5e6))), { type: 'joint', error: 'payload_uri too long' });
	t.deepEqual(getEarlyError(tamper(objUnit, 2, uri + '/x')), { type: 'joint', error: 'wrong payload_uri hash' });
	t.deepEqual(getEarlyError(tamper(objUnit, 2, 1)), { type: 'joint', error: 'no payload uri' });
	const copy = tamper(objUnit, 2, uri);
	delete copy.messages[2].payload_uri;
	copy.payload_commission = objectLength.getTotalPayloadSize(copy);
	t.deepEqual(getEarlyError(copy), { type: 'joint', error: 'no payload uri' });
});

test('a malformed payload_uri_hash is a unit error as it is covered by the unit hash', t => {
	const objUnit = composeUnit({ app: 'text', payload_location: 'uri', payload_hash: 'a'.repeat(44), payload_uri: uri, payload_uri_hash: 'short' });
	t.deepEqual(getEarlyError(objUnit), { type: 'unit', error: 'wrong length of payload uri hash' });
	t.deepEqual(getEarlyError(tamper(objUnit, 2, 'x'.repeat(5e6))), { type: 'unit', error: 'wrong length of payload uri hash' });
});

test('falsy temp data that pushes the unit over the size limit is a joint error, never a unit error', t => {
	// temp_data without data, which is allowed after the data is purged
	const temp_data = { data_length: 8, data_hash: objectHash.getBase64Hash(0, true) };
	const temp_data_message = { app: 'temp_data', payload_location: 'inline', payload_hash: objectHash.getBase64Hash(temp_data, true), payload: temp_data };
	const getSize = objUnit => objUnit.headers_commission + objUnit.payload_commission;
	const composeWithFiller = filler_length => {
		const filler = { text: 'x'.repeat(filler_length) };
		const objUnit = composeUnit(temp_data_message);
		objUnit.messages.push({ app: 'data', payload_location: 'inline', payload_hash: objectHash.getBase64Hash(filler, true), payload: filler });
		objUnit.payload_commission = objectLength.getTotalPayloadSize(objUnit);
		objUnit.unit = objectHash.getUnitHash(objUnit);
		return objUnit;
	};
	const objUnit = composeWithFiller(constants.MAX_UNIT_LENGTH - getSize(composeWithFiller(0)));
	t.true(getSize(objUnit) <= constants.MAX_UNIT_LENGTH && getSize(objUnit) > constants.MAX_UNIT_LENGTH - 12);
	t.deepEqual(getEarlyError(objUnit), {});
	// a unit that is too large without any falsy temp data is still a unit error
	t.deepEqual(getEarlyError(composeWithFiller(constants.MAX_UNIT_LENGTH)), { type: 'unit', error: 'unit too large' });

	for (let data of [0, false, '', null]) {
		const copy = JSON.parse(JSON.stringify(objUnit));
		copy.messages[2].payload.data = data;
		copy.payload_commission = objectLength.getTotalPayloadSize(copy);
		t.is(objectHash.getUnitHash(copy), objUnit.unit);
		t.true(getSize(copy) > constants.MAX_UNIT_LENGTH);
		t.deepEqual(getEarlyError(copy), { type: 'joint', error: 'unit too large' });
	}
});
