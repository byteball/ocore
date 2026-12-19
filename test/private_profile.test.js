const path = require('path');
const shell = require('child_process').execSync;

process.env.devnet = 1;
const constants = require("../constants.js");
const objectHash = require("../object_hash.js");
const desktop_app = require('../desktop_app.js');
const dst_dir = __dirname + '/.testdata-' + path.basename(__filename);
desktop_app.getAppDataDir = () => dst_dir;
shell('rm -rf ' + dst_dir);

const db = require('../db.js');
const storage = require('../storage.js');
const privateProfile = require('../private_profile.js');
const test = require('ava');

const unit = 'u'.repeat(44);
const payload_hash = 'p'.repeat(44);
const address = 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT';
const attestor_address = 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU';

// the attestor attests only the fields of attested_src_profile, then the profile is validated with src_profile
function validate(attested_src_profile, src_profile) {
	const hidden_profile = Object.create(null);
	for (const field in attested_src_profile)
		hidden_profile[field] = objectHash.getBase64Hash(attested_src_profile[field], true);
	const profile_hash = objectHash.getBase64Hash(hidden_profile, true);
	const objJoint = {
		unit: {
			version: constants.version,
			authors: [{ address: attestor_address }],
			messages: [{ app: 'attestation', payload_hash, payload: { address, profile: { profile_hash } } }],
		}
	};
	const restoreReadJoint = storage.readJoint;
	const restoreQuery = db.query;
	storage.readJoint = (conn, unit, callbacks) => callbacks.ifFound(objJoint);
	db.query = (sql, params, cb) => cb([]);
	return new Promise(resolve => {
		privateProfile.parseAndValidatePrivateProfile({ unit, payload_hash, src_profile }, (err, ...res) => {
			storage.readJoint = restoreReadJoint;
			db.query = restoreQuery;
			resolve(err || res);
		});
	});
}

const attested = { first_name: ['John', 'blinding1'], last_name: ['Doe', 'blinding2'] };

test.serial('a private profile with the attested fields is valid', async t => {
	t.deepEqual(await validate(attested, JSON.parse(JSON.stringify(attested))), [address, attestor_address, false]);
});

test.serial('a private profile with an added field is not valid', async t => {
	const src_profile = Object.assign(JSON.parse(JSON.stringify(attested)), { id_number: ['12345', 'blinding3'] });
	t.deepEqual(await validate(attested, src_profile), "wrong profile hash");
});

test.serial('a private profile with an added field named __proto__ is not valid', async t => {
	// JSON.parse creates an own property named __proto__
	const src_profile = JSON.parse('{"first_name":["John","blinding1"],"last_name":["Doe","blinding2"],"__proto__":["fake","blinding3"]}');
	t.deepEqual(Object.keys(src_profile).length, 3);
	t.deepEqual(await validate(attested, src_profile), "wrong profile hash");
});

test.serial('a field named __proto__ is valid if it was attested', async t => {
	const json = '{"first_name":["John","blinding1"],"__proto__":["real","blinding3"]}';
	t.deepEqual(await validate(JSON.parse(json), JSON.parse(json)), [address, attestor_address, false]);
});

test.serial('parseSrcProfile keeps a disclosed field named __proto__', t => {
	const src_profile = JSON.parse('{"first_name":["John","blinding1"],"hidden":"' + 'h'.repeat(44) + '","__proto__":["real","blinding3"]}');
	const assocPrivateData = privateProfile.parseSrcProfile(src_profile);
	t.deepEqual(Object.keys(assocPrivateData).sort(), ['__proto__', 'first_name']);
	t.deepEqual(Object.getOwnPropertyDescriptor(assocPrivateData, '__proto__').value, 'real');
	t.deepEqual(Object.getPrototypeOf(assocPrivateData), Object.prototype);
});
