const path = require('path');
const shell = require('child_process').execSync;

process.env.devnet = 1;
const desktop_app = require('../desktop_app.js');
const dst_dir = __dirname + '/.testdata-' + path.basename(__filename);
desktop_app.getAppDataDir = () => dst_dir;
shell('rm -rf ' + dst_dir);

const privatePayment = require('../private_payment.js');
const test = require('ava');

const unit = 'p+U9OB+JOCW5/7hXiRpVw65HwzFprNfj68PCy/7BR6A=';
const asset = 's7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=';
const element = { unit, message_index: 0, payload: { asset, inputs: [{}], outputs: [{}] } };

test('a well-formed private chain has no format error', t => {
	t.deepEqual(privatePayment.getPrivateChainFormatError([element]), null);
	t.deepEqual(privatePayment.getPrivateChainFormatError([element, element]), null);
});

const malformedChains = [
	['not an array', {}, "private chain must be a non-empty array"],
	['empty', [], "private chain must be a non-empty array"],
	['null element', [element, null], "private element 1 is not an object"],
	['short unit in a past element', [element, Object.assign({}, element, { unit: 'xyz' })], "invalid unit in private element 1"],
	['non-base64 unit of the right length', [Object.assign({}, element, { unit: '!'.repeat(44) })], "invalid unit in private element 0"],
	['unit is not a string', [Object.assign({}, element, { unit: { a: 1 } })], "invalid unit in private element 0"],
	['no payload', [{ unit }], "no payload in private element 0"],
	['bad asset', [{ unit, payload: { asset: 'base' } }], "invalid asset in private element 0"],
	['asset is not a string', [element, { unit, payload: { asset: [asset] } }], "invalid asset in private element 1"],
];

malformedChains.forEach(([name, chain, error]) => {
	test('malformed private chain: ' + name, t => {
		t.deepEqual(privatePayment.getPrivateChainFormatError(chain), error);
	});
});
