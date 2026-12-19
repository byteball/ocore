var path = require('path');
var shell = require('child_process').execSync;
var _ = require('lodash');

process.env.devnet = 1;
var constants = require("../constants.js");
var objectHash = require("../object_hash.js");
var desktop_app = require('../desktop_app.js');
desktop_app.getAppDataDir = function () { return __dirname + '/.testdata-' + path.basename(__filename); }

var src_dir = __dirname + '/initial-testdata-' + path.basename(__filename);
var dst_dir = __dirname + '/.testdata-' + path.basename(__filename);
//shell('mkdir ' + dst_dir);
shell('rm -rf ' + dst_dir);
shell('cp -r ' + src_dir + '/ ' + dst_dir);

var db = require('../db.js');
var aa_validation = require('../aa_validation.js');
var aa_composer = require('../aa_composer.js');
var storage = require('../storage.js');
var eventBus = require('../event_bus.js');
var network = require('../network.js'); // to initialize caches
var test = require('ava');

process.on('unhandledRejection', up => { throw up; });

var readGetterProps = function (aa_address, func_name, cb) {
	storage.readAAGetterProps(db, aa_address, func_name, null, cb);
};

function validateAA(aa, cb) {
	aa_validation.validateAADefinition(aa, readGetterProps, Number.MAX_SAFE_INTEGER, cb);
}

function addAA(aa) {
	var address = objectHash.getChash160(aa);
	db.query("INSERT " + db.getIgnore() + " INTO addresses (address) VALUES(?)", [address]);
	storage.insertAADefinitions(db, [{ address, definition: aa }], constants.GENESIS_UNIT, 1, 0, false);
}

async function asyncAddAA(aa) {
	var address = objectHash.getChash160(aa);
	await db.query("INSERT " + db.getIgnore() + " INTO addresses (address) VALUES(?)", [address]);
	await storage.insertAADefinitions(db, [{ address, definition: aa }], constants.GENESIS_UNIT, 1, 0, false);
}

var old_cache = {};

// this hack is necessary only for 1-witness network where an AA-response unit can rebuild the MC to itself
function fixCache() {
	if (Object.keys(old_cache.assocUnstableUnits).length !== 1)
		return;
	for (var unit in storage.assocUnstableUnits) {
		var objUnit = storage.assocUnstableUnits[unit];
		if (objUnit.is_free) {
			objUnit.is_on_main_chain = old_cache.assocUnstableUnits[unit].is_on_main_chain;
			objUnit.main_chain_index = old_cache.assocUnstableUnits[unit].main_chain_index;
		}
	}
}

test.before.cb(t => {
	db.query("INSERT INTO units (unit, headers_commission, payload_commission) VALUES(?, 0, 0)", [constants.GENESIS_UNIT]);
	eventBus.once('caches_ready', () => {
		old_cache.assocUnstableUnits = _.cloneDeep(storage.assocUnstableUnits);
		old_cache.assocStableUnits = _.cloneDeep(storage.assocStableUnits);
		old_cache.assocUnstableMessages = _.cloneDeep(storage.assocUnstableMessages);
		old_cache.assocBestChildren = _.cloneDeep(storage.assocBestChildren);
		old_cache.assocStableUnitsByMci = _.cloneDeep(storage.assocStableUnitsByMci);
		t.end();
	});
});

test.after.always.cb(t => {
	db.close(t.end);
	console.log('***** aa_composer.test done');
});

test.cb.serial('AA with response vars', t => {
	var trigger = { outputs: { base: 40000 }, data: { x: 333 } };
	var aa = ['autonomous agent', {
		bounce_fees: { base: 10000 },
		doc_url: 'https://myapp.com/description.json',
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					init: "{response['received_amount'] = trigger.output[[asset=base]];}",
					outputs: [
						{address: "{trigger.address}", amount: "{trigger.output[[asset=base]] - 2000}"}
					]
				}
			}
		]
	}];

	validateAA(aa, async err => {
		t.deepEqual(err, null);

		var address = objectHash.getChash160(aa);
		await addAA(aa);
		
		aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
			t.deepEqual(arrResponses.length, 1);
			t.deepEqual(arrResponses[0].bounced, false);
			t.deepEqual(arrResponses[0].response.responseVars.received_amount, 40000);
			t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'payment'); }).payload.outputs.find(function (output) { return (output.address === trigger.address); }).amount, 38000);
			fixCache();
			t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
			t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
			t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
			t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
			t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
			t.end();
		});
	});
});

test.cb.serial('less than bounce fees', t => {
	var trigger = { outputs: { base: 2000 }, data: { x: 333 } };
	var aa = ['autonomous agent', {
		bounce_fees: { base: 10000 },
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: "{trigger.address}", amount: "{trigger.output[[asset=base]] - 500}"}
					]
				}
			}
		]
	}];
	var address = objectHash.getChash160(aa);
	addAA(aa);
	
	aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
		t.deepEqual(arrResponses.length, 1);
		t.deepEqual(arrResponses[0].aa_address, address);
		t.deepEqual(arrResponses[0].bounced, true);
		t.deepEqual(arrResponses[0].response_unit, null);
		t.deepEqual(arrResponses[0].objResponseUnit, null);
		t.deepEqual(arrResponses[0].response.error, "received bytes are not enough to cover bounce fees");
		fixCache();
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
		t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
		t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
		t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
		t.end();
	});
});

const frozen_asset = 'A'.repeat(43) + '=';

async function addFrozenAsset() {
	await db.query("INSERT " + db.getIgnore() + " INTO units (unit, is_free, headers_commission, payload_commission) VALUES(?, 0, 0, 0)", [frozen_asset]);
	await db.query("INSERT " + db.getIgnore() + " INTO assets (unit, message_index, is_private, is_transferrable, auto_destroy, fixed_denominations, issued_by_definer_only, cosigned_by_definer, spender_attested) VALUES(?, 0, 0, 1, 0, 0, 0, 0, 0)", [frozen_asset]);
}

async function addAAWithFrozenAsset(aa, balance = BigInt(constants.MAX_AA_BALANCE) + BigInt(1000000)) {
	const address = objectHash.getChash160(aa);
	await asyncAddAA(aa);
	await addFrozenAsset();
	await db.query("INSERT INTO aa_balances (address, asset, balance) VALUES (?, ?, " + balance + ")", [address, frozen_asset]);
	return address;
}

test.cb.serial('trigger carrying a frozen asset bounces', t => {
	var trigger = { outputs: { base: 2000, [frozen_asset]: 1000 }, data: { x: 333 } }; // too little base to send a bounce response
	var aa = ['autonomous agent', {
		bounce_fees: { base: 10000 },
		messages: [{ app: 'state', state: "{ var['x'] = 1; }" }]
	}];
	addAAWithFrozenAsset(aa).then(address => {
		aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
			t.deepEqual(arrResponses.length, 1);
			t.deepEqual(arrResponses[0].bounced, true);
			t.true(arrResponses[0].response.error.startsWith("balance overflow"));
			t.end();
		});
	});
});

test.cb.serial('overflowing balance is not clamped, so that the refund can reduce it', t => {
	var trigger = { outputs: { base: 40000, [frozen_asset]: 2e6 }, data: { x: 333 } };
	var aa = ['autonomous agent', {
		bounce_fees: { base: 10001 },
		messages: [{ app: 'state', state: "{ var['x'] = 1; }" }]
	}];
	addAAWithFrozenAsset(aa).then(async address => {
		await db.query("UPDATE aa_balances SET balance=balance-1000000 WHERE address=? AND asset=?", [address, frozen_asset]);
		aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
			t.deepEqual(arrResponses.length, 1);
			t.deepEqual(arrResponses[0].bounced, true);
			t.true(arrResponses[0].response.error.startsWith("balance overflow"));
			t.true(arrResponses[0].balances[frozen_asset] > constants.MAX_AA_BALANCE + 1e5); // the refund of the fake asset fails, so the full amount stays
			t.end();
		});
	});
});

test.cb.serial('balance exactly at the maximum is not pinned', t => {
	var trigger = { outputs: { base: 40000 }, data: { x: 555 } };
	var aa = ['autonomous agent', {
		bounce_fees: { base: 10002 },
		messages: [{
			app: 'payment',
			payload: {
				asset: frozen_asset,
				outputs: [{ address: "{trigger.address}", amount: 1000 }]
			}
		}]
	}];
	addAAWithFrozenAsset(aa, BigInt(constants.MAX_AA_BALANCE)).then(address => {
		aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
			t.deepEqual(arrResponses.length, 1);
			t.false(arrResponses[0].response.error.includes("is frozen"));
			t.end();
		});
	});
});

test.cb.serial('AA cannot send a frozen asset', t => {
	var trigger = { outputs: { base: 40000 }, data: { x: 444 } };
	var aa = ['autonomous agent', {
		bounce_fees: { base: 10000 },
		messages: [{
			app: 'payment',
			payload: {
				asset: frozen_asset,
				outputs: [{ address: "{trigger.address}", amount: 1000 }]
			}
		}]
	}];
	addAAWithFrozenAsset(aa).then(address => {
		aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
			t.deepEqual(arrResponses.length, 1);
			t.deepEqual(arrResponses[0].bounced, true);
			t.true(arrResponses[0].response.error.startsWith("asset " + frozen_asset + " is frozen"));
			t.end();
		});
	});
});

// the AA is defined when its address already holds count outputs of 9e15 each
function testAADefinedAboveMaximum(title, message_index, count, expected_balance) {
	test.cb.serial(title, t => {
		const funding_unit = 'B'.repeat(43) + '=';
		var trigger = { outputs: { base: 40000 }, data: { x: 666 } };
		var aa = ['autonomous agent', {
			bounce_fees: { base: 10010 + message_index },
			messages: [{
				app: 'payment',
				payload: {
					asset: frozen_asset,
					outputs: [{ address: "{trigger.address}", amount: 1000 }]
				}
			}]
		}];
		const address = objectHash.getChash160(aa);
		(async () => {
			await addFrozenAsset();
			await db.query("INSERT " + db.getIgnore() + " INTO units (unit, is_free, is_aa_response, headers_commission, payload_commission) VALUES(?, 0, 1, 0, 0)", [funding_unit]);
			const arrValues = [];
			for (let i = 0; i < count; i++)
				arrValues.push("('" + funding_unit + "', " + message_index + ", " + i + ", '" + frozen_asset + "', '" + address + "', 9000000000000000)");
			await db.query("INSERT INTO outputs (unit, message_index, output_index, asset, address, amount) VALUES " + arrValues.join(', '));
			await asyncAddAA(aa);
			const rows = await db.query("SELECT CAST(balance AS TEXT) AS balance FROM aa_balances WHERE address=? AND asset=?", [address, frozen_asset]);
			t.deepEqual(rows[0].balance, expected_balance);
			aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
				t.deepEqual(arrResponses.length, 1);
				t.deepEqual(arrResponses[0].bounced, true);
				t.true(arrResponses[0].response.error.startsWith("asset " + frozen_asset + " is frozen"));
				t.end();
			});
		})();
	});
}

testAADefinedAboveMaximum('AA defined with outputs above the maximum keeps the exact balance and is frozen', 0, 1000, '9000000000000000000');
testAADefinedAboveMaximum('AA defined with outputs that overflow BIGINT is clamped and frozen', 1, 1100, '9223372036854775807');

test.cb.serial('chain of AAs', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 40000 }, data: { x: 333 }, address: trigger_address };

	var secondary_aa = ['autonomous agent', {
		bounce_fees: { base: 10000 },
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: "{trigger.initial_address}", amount: "{trigger.output[[asset=base]] - 2000}"}
					]
				}
			},
			{
				app: 'state',
				state: `{
					var['who'] = trigger.address || timestamp;
					var['initial'] = trigger.initial_address || timestamp;
					var['initial_unit'] = trigger.initial_unit;
					var['large_num2'] = var[trigger.address]['large_num'] + 1;
					var['long_num2'] = var[trigger.address]['long_num'] + 1;
					var['number_of_responses'] = number_of_responses;
					var['previous_aa_responses_trigger_address'] = previous_aa_responses[0].trigger_address;
					var['previous_aa_responses_unit'] = previous_aa_responses[0].unit_obj.unit;
				}`
			}
		]
	}];
	var secondary_address = objectHash.getChash160(secondary_aa);
	addAA(secondary_aa);

	var primary_aa = ['autonomous agent', {
		bounce_fees: { base: 10000 },
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: secondary_address, amount: "{trigger.output[[asset=base]] - 1000}"}
					]
				}
			},
			{
				app: 'state',
				state: `{
					var['who'] = trigger.address || timestamp;
					var['initial'] = trigger.initial_address || timestamp;
					var['large_num'] = 1e15;
					var['long_num'] = 0.000678901234567;
				}`
			}
		]
	}];
	var primary_address = objectHash.getChash160(primary_aa);
	addAA(primary_aa);
	
	aa_composer.dryRunPrimaryAATrigger(trigger, primary_address, primary_aa, (arrResponses) => {
		t.deepEqual(arrResponses.length, 2);
		t.deepEqual(arrResponses[0].aa_address, primary_address);
		t.deepEqual(arrResponses[0].bounced, false);
		t.deepEqual(arrResponses[0].response.error, undefined);
		t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'payment'); }).payload.outputs.find(function (output) { return (output.address === secondary_address); }).amount, 39000);
		t.deepEqual(arrResponses[0].updatedStateVars[primary_address], {
			who: { value: trigger_address + arrResponses[0].objResponseUnit.timestamp },
			initial: { value: trigger_address + arrResponses[0].objResponseUnit.timestamp },
			large_num: { value: 1e15 },
			long_num: { value: 0.000678901234567 },
		});
		t.deepEqual(arrResponses[0].updatedStateVars[secondary_address], {
			who: { value: primary_address + arrResponses[1].objResponseUnit.timestamp },
			initial: { value: trigger_address + arrResponses[1].objResponseUnit.timestamp },
			initial_unit: { value: arrResponses[0].trigger_unit },
			number_of_responses: { value: 1 },
			previous_aa_responses_trigger_address: { value: trigger_address },
			previous_aa_responses_unit: { value: arrResponses[0].response_unit },
			large_num2: { value: 1e15 }, // the same due to loss of precision
			long_num2: { value: 1.00067890123457 }, // rounded to 15 significant digits (but uses cached vars)
		});
		
		t.deepEqual(arrResponses[1].aa_address, secondary_address);
		t.deepEqual(arrResponses[1].bounced, false);
		t.deepEqual(arrResponses[1].response.error, undefined);
		t.deepEqual(arrResponses[1].objResponseUnit.messages.find(function (message) { return (message.app === 'payment'); }).payload.outputs.find(function (output) { return (output.address === trigger_address); }).amount, 37000);
		t.deepEqual(arrResponses[1].updatedStateVars, undefined);
		
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
		t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
		t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
		t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
		t.end();
	});
});


test.cb.serial('AA with state changes only', t => {
	var trigger = { outputs: { base: 40000 }, data: { x: 333 } };
	var aa = ['autonomous agent', {
		messages: [
			{
				app: 'state',
				state: `{
					var['count'] += 1;
					var['unit'] = response_unit;
				}`
			}
		]
	}];
	var address = objectHash.getChash160(aa);
	addAA(aa);
	
	aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
		t.deepEqual(arrResponses.length, 1);
		t.deepEqual(arrResponses[0].bounced, false);
		t.deepEqual(arrResponses[0].updatedStateVars[address].count.delta, 1);
		t.deepEqual(arrResponses[0].updatedStateVars[address].unit.value, false);
		fixCache();
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
		t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
		t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
		t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
		t.end();
	});
});


test.cb.serial('AA with insufficient balance for storage', t => {
	var trigger = { outputs: { base: 40000 }, data: { x: 333 } };
	var aa = ['autonomous agent', {
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: "{trigger.address}"}
					]
				}
			},
			{
				app: 'state',
				state: `{
					var['count'] += 1;
					var['unit'] = response_unit;
					var['last_addr'] = trigger.address;
				}`
			}
		]
	}];
	var address = objectHash.getChash160(aa);
	addAA(aa);
	
	aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
		t.deepEqual(arrResponses.length, 1);
		console.log('--- responses', arrResponses);
		t.deepEqual(arrResponses[0].bounced, true);
		fixCache();
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
		t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
		t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
		t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
		t.end();
	});
});

test.cb.serial('AA with storage < 60 bytes', t => {
	// state var size is only 54 bytes
	var trigger = { outputs: { base: 40000 }, data: { x: 333 } };
	var aa = ['autonomous agent', {
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: "{trigger.address}"}
					]
				}
			},
			{
				app: 'state',
				state: `{
					var['count'] += 1;
					var['unit'] = response_unit;
				}`
			}
		]
	}];
	var address = objectHash.getChash160(aa);
	addAA(aa);
	
	aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
		t.deepEqual(arrResponses.length, 1);
		console.log('--- responses', arrResponses);
		t.deepEqual(arrResponses[0].bounced, false);
		fixCache();
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
		t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
		t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
		t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
		t.end();
	});
});


test.cb.serial('recently defined asset', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 40000 }, data: { x: 333 }, address: trigger_address };

	var secondary_aa = ['autonomous agent', {
		messages: [
			{
				app: 'state',
				state: `{
					$asset = var[trigger.address]['asset'];
					var['asset'] = $asset;
					var['exists'] = asset[$asset].exists;
					var['is_issued'] = asset[$asset].is_issued;
				}`
			}
		]
	}];
	var secondary_address = objectHash.getChash160(secondary_aa);
	addAA(secondary_aa);

	var primary_aa = ['autonomous agent', {
		messages: [
			{
				app: 'asset',
				payload: {
					cap: 1e6,
					is_private: false,
					is_transferrable: true,
					auto_destroy: false,
					fixed_denominations: false,
					issued_by_definer_only: true,
					cosigned_by_definer: false,
					spender_attested: false,
				}
			},
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: secondary_address, amount: "{trigger.output[[asset=base]] - 1000}"}
					]
				}
			},
			{
				app: 'state',
				state: `{
					var['asset'] = response_unit;
				}`
			}
		]
	}];
	var primary_address = objectHash.getChash160(primary_aa);
	addAA(primary_aa);
	
	aa_composer.dryRunPrimaryAATrigger(trigger, primary_address, primary_aa, (arrResponses) => {
		t.deepEqual(arrResponses.length, 2);
		t.deepEqual(arrResponses[0].aa_address, primary_address);
		t.deepEqual(arrResponses[0].bounced, false);
		t.deepEqual(arrResponses[0].response.error, undefined);
		t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'payment'); }).payload.outputs.find(function (output) { return (output.address === secondary_address); }).amount, 39000);
		let asset = arrResponses[0].updatedStateVars[primary_address].asset.value;
		
		t.deepEqual(arrResponses[1].aa_address, secondary_address);
		t.deepEqual(arrResponses[1].bounced, false);
		t.deepEqual(arrResponses[1].response.error, undefined);
		t.deepEqual(arrResponses[1].response.info, 'no messages after filtering');
		t.deepEqual(arrResponses[0].updatedStateVars[secondary_address].asset.value, asset);
		t.deepEqual(arrResponses[0].updatedStateVars[secondary_address].exists.value, 1); // converted from true
		t.deepEqual(arrResponses[0].updatedStateVars[secondary_address].is_issued.value, false); // false=deleted
		
		fixCache();
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
		t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
		t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
		t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
		t.end();
	});
});


test.cb.serial('issue recently defined asset', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { define: true }, address: trigger_address };

	// a chain of 3 AA responses
	// 1. define asset, save var['asset'] state var, and send bytes to bouncer AA
	// 2. bouncer reflects the bytes back
	// 3. the 1st AA acts again, it reads the state var and issues the asset

	var bouncer_aa = ['autonomous agent', {
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: "{trigger.address}", amount: "{trigger.output[[asset=base]] - 1000}"}
					]
				}
			},
		]
	}];
	var bouncer_address = objectHash.getChash160(bouncer_aa);
	addAA(bouncer_aa);

	var asset_aa = ['autonomous agent', {
		messages: {
			cases: [
				{
					if: "{trigger.data.define}",
					messages: [
						{
							app: 'asset',
							payload: {
								cap: 1e6,
								is_private: false,
								is_transferrable: true,
								auto_destroy: false,
								fixed_denominations: false,
								issued_by_definer_only: true,
								cosigned_by_definer: false,
								spender_attested: false,
							}
						},
						{
							app: 'payment',
							payload: {
								asset: 'base',
								outputs: [
									{address: bouncer_address, amount: "{trigger.output[[asset=base]] - 1000}"}
								]
							}
						},
						{
							app: 'state',
							state: `{
								var['asset'] = response_unit;
							}`
						}
					]
				},
				{
					if: `{trigger.address == '${bouncer_address}' AND var['asset']}`,
					messages: [{
						app: 'payment',
						payload: {
							asset: "{var['asset']}",
							outputs: [
								{address: "{trigger.initial_address}", amount: "{asset[var['asset']].cap}"}
							]
						}
					}]
				},
			]
		}
	}];
	var asset_address = objectHash.getChash160(asset_aa);
	addAA(asset_aa);
	
	aa_composer.dryRunPrimaryAATrigger(trigger, asset_address, asset_aa, (arrResponses) => {
		t.deepEqual(arrResponses.length, 3);
		t.deepEqual(arrResponses[0].aa_address, asset_address);
		t.deepEqual(arrResponses[0].bounced, false);
		t.deepEqual(arrResponses[0].response.error, undefined);
		t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'payment'); }).payload.outputs.find(function (output) { return (output.address === bouncer_address); }).amount, 9000);
		let asset = arrResponses[0].updatedStateVars[asset_address].asset.value;
		
		t.deepEqual(arrResponses[1].aa_address, bouncer_address);
		t.deepEqual(arrResponses[1].bounced, false);
		t.deepEqual(arrResponses[1].response.error, undefined);
		
		t.deepEqual(arrResponses[2].aa_address, asset_address);
		t.deepEqual(arrResponses[2].bounced, false);
		t.deepEqual(arrResponses[2].response.error, undefined);
		t.deepEqual(arrResponses[2].objResponseUnit.messages.find(function (message) { return (message.app === 'payment' && message.payload.asset === asset); }).payload.outputs.find(function (output) { return (output.address === trigger_address); }).amount, 1e6);
		
		fixCache();
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
		t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
		t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
		t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
		t.end();
	});
});


test.cb.serial('define new AA and activate it', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { define: true }, address: trigger_address };

	// a chain of 3 AA responses
	// 1. define new AA, save its address in var['new_aa'] state var, and send bytes to forwarder AA
	// 2. forwarder sends the bytes to the new AA
	// 3. the new AA posts data

	var data_poster_hidden_definition = ['autonomous agent', {
		messages: [
			{
				app: 'data',
				payload: {
					trigger_address: "{'{trigger.address}'}",
					amount_received: "{'{trigger.output[[asset=base]]}'}",
				}
			},
		]
	}];

	var forwarder_aa = ['autonomous agent', {
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: "{var[trigger.address]['new_aa']}", amount: "{trigger.output[[asset=base]] - 1000}"}
					]
				}
			},
		]
	}];
	var forwarder_address = objectHash.getChash160(forwarder_aa);
	addAA(forwarder_aa);


	var definition_aa = ['autonomous agent', {
		messages: [
			{
				app: 'definition',
				payload: {
					definition: data_poster_hidden_definition,
				}
			},
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: forwarder_address, amount: "{trigger.output[[asset=base]] - 1000}"}
					]
				}
			},
			{
				app: 'state',
				state: `{
					var['new_aa'] = unit[response_unit].messages[[.app='definition']].payload.address;
				}`
			}
		]
	}];
	var definition_aa_address = objectHash.getChash160(definition_aa);
	addAA(definition_aa);
	
	aa_composer.dryRunPrimaryAATrigger(trigger, definition_aa_address, definition_aa, (arrResponses) => {
		t.deepEqual(arrResponses.length, 3);
		t.deepEqual(arrResponses[0].aa_address, definition_aa_address);
		t.deepEqual(arrResponses[0].bounced, false);
		t.deepEqual(arrResponses[0].response.error, undefined);
		t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'payment'); }).payload.outputs.find(function (output) { return (output.address === forwarder_address); }).amount, 9000);
		let new_aa_address = arrResponses[0].updatedStateVars[definition_aa_address].new_aa.value;
		t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'definition'); }).payload.address, new_aa_address);
		
		t.deepEqual(arrResponses[1].aa_address, forwarder_address);
		t.deepEqual(arrResponses[1].bounced, false);
		t.deepEqual(arrResponses[1].response.error, undefined);
		
		t.deepEqual(arrResponses[2].aa_address, new_aa_address);
		t.deepEqual(arrResponses[2].bounced, false);
		t.deepEqual(arrResponses[2].response.error, undefined);
		t.deepEqual(arrResponses[2].objResponseUnit.messages.find(function (message) { return (message.app === 'data'); }).payload, {trigger_address: forwarder_address, amount_received: 8000});
		
		fixCache();
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
		t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
		t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
		t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
		t.end();
	});
});


test.cb.serial('parameterized AA', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { define: true }, address: trigger_address };

	var base_aa = ['autonomous agent', {
		messages: [
			{
				app: 'data',
				payload: {
					expiry: `{params.expiry}`,
				}
			},
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: `{trigger.address}`, amount: "{trigger.output[[asset=base]] - params.fee}"}
					]
				}
			},
			{
				app: 'state',
				state: `{
					var['me'] = this_address;
				}`
			}
		]
	}];
	var base_aa_address = objectHash.getChash160(base_aa);
	addAA(base_aa);

	var parameterized_aa = ['autonomous agent', {
		base_aa: base_aa_address,
		params: {expiry: '2020-01-31', fee: 2000},
	}]
	var parameterized_aa_address = objectHash.getChash160(parameterized_aa);
	addAA(parameterized_aa);
	
	aa_composer.dryRunPrimaryAATrigger(trigger, parameterized_aa_address, parameterized_aa, (arrResponses) => {
		t.deepEqual(arrResponses.length, 1);
		t.deepEqual(arrResponses[0].aa_address, parameterized_aa_address);
		t.deepEqual(arrResponses[0].bounced, false);
		t.deepEqual(arrResponses[0].response.error, undefined);
		t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'payment'); }).payload.outputs.find(function (output) { return (output.address === trigger_address); }).amount, 8000);
		let me = arrResponses[0].updatedStateVars[parameterized_aa_address].me.value;
		t.deepEqual(me, parameterized_aa_address);
		t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'data'); }).payload, {expiry: '2020-01-31'});
				
		fixCache();
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
		t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
		t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
		t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
		t.end();
	});
});


test.cb.serial('reading definition in parameterized AA', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { define: true }, address: trigger_address };

	var base_aa = ['autonomous agent', {
		messages: [
			{
				app: 'data',
				payload: {
					expiry: `{params.expiry}`,
					base: `{definition[this_address].1.base_aa}`,
					deep: `{definition[definition[this_address][1].base_aa].1.messages[[.app='data']].payload.expiry}`,
				}
			},
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: `{trigger.address}`, amount: "{trigger.output[[asset=base]] - params.fee}"}
					]
				}
			},
			{
				app: 'state',
				state: `{
					var['me'] = this_address;
				}`
			}
		]
	}];
	var base_aa_address = objectHash.getChash160(base_aa);
	addAA(base_aa);

	var parameterized_aa = ['autonomous agent', {
		base_aa: base_aa_address,
		params: {expiry: '2020-01-31', fee: 2000},
	}]
	var parameterized_aa_address = objectHash.getChash160(parameterized_aa);
	addAA(parameterized_aa);
	
	aa_composer.dryRunPrimaryAATrigger(trigger, parameterized_aa_address, parameterized_aa, (arrResponses) => {
		t.deepEqual(arrResponses.length, 1);
		t.deepEqual(arrResponses[0].aa_address, parameterized_aa_address);
		t.deepEqual(arrResponses[0].bounced, false);
		t.deepEqual(arrResponses[0].response.error, undefined);
		t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'payment'); }).payload.outputs.find(function (output) { return (output.address === trigger_address); }).amount, 8000);
		let me = arrResponses[0].updatedStateVars[parameterized_aa_address].me.value;
		t.deepEqual(me, parameterized_aa_address);
		t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'data'); }).payload, {expiry: '2020-01-31', base: base_aa_address, deep: '{params.expiry}'});
				
		fixCache();
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
		t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
		t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
		t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
		t.end();
	});
});

test.cb.serial('AA with functions', t => {
	var trigger = { outputs: { base: 10000 }, data: { x: 5 } };
	var aa = ['autonomous agent', {
		init: `{
			$f = ($x) => {
				$y = $x * var['s'];
				$y
			};
		}`,
		messages: [
			{
				app: 'state',
				state: `{
					$f2 = ( $x ) => {
						$x + $f ($x) + trigger.data.x
					};
					var['v1'] = $f(2);
					var['s'] = 3;
					var['v2'] = $f ( 2 );
					var['v3'] = $f2 ( 2 );
				}`
			}
		]
	}];
	var address = objectHash.getChash160(aa);
	addAA(aa);
	
	aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
		t.deepEqual(arrResponses.length, 1);
		t.deepEqual(arrResponses[0].bounced, false);
		t.deepEqual(arrResponses[0].updatedStateVars[address].v1.value, 0);
		t.deepEqual(arrResponses[0].updatedStateVars[address].v2.value, 6);
		t.deepEqual(arrResponses[0].updatedStateVars[address].v3.value, 2 + 6 + 5);
		fixCache();
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
		t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
		t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
		t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
		t.end();
	});
});

test.cb.serial('AA with messages composed of objects', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { x: 5 }, address: trigger_address };
	var aa = ['autonomous agent', {
		init: `{
			$getPayload = ($fee) => {
				$output = {
					address: trigger.address,
					amount: trigger.output[[asset=base]] - $fee
				};
				{
					asset: 'base',
					outputs: [$output]
				}
			};
			$profile = {
				first_name: "William",
				born: 1564
			};
		}`,
		messages: [
			{
				app: 'payment',
				payload: `{$getPayload(1000)}`
			},
			{
				app: 'attestation',
				payload: {
					address: `{trigger.address}`,
					profile: `{$profile}`
				}
			},
		]
	}];

	validateAA(aa, err => {
		t.deepEqual(err, null);

		var address = objectHash.getChash160(aa);
		addAA(aa);
		
		aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
			t.deepEqual(arrResponses.length, 1);
			t.deepEqual(arrResponses[0].bounced, false);
			t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'payment'); }).payload.outputs.find(function (output) { return (output.address === trigger_address); }).amount, 9000);
			t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'attestation'); }).payload.profile.first_name, 'William');
			fixCache();
			t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
			t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
			t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
			t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
			t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
			t.end();
		});
	});
});

test.cb.serial('AA with generated messages', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { x: 5 }, address: trigger_address };
	var aa = ['autonomous agent', {
		init: `{
			$getMessage = ($fee) => {
				$output = {
					address: trigger.address,
					amount: trigger.output[[asset=base]] - $fee
				};
				return {
					app: 'payment',
					payload: {
						asset: 'base',
						outputs: [$output]
					}
				};					
			};
		}`,
		messages: [
			`{$getMessage(1000)}`,
			{
				app: 'state',
				state: `{}`
			}
		]
	}];

	validateAA(aa, err => {
		t.deepEqual(err, null);

		var address = objectHash.getChash160(aa);
		addAA(aa);
		
		aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
			t.deepEqual(arrResponses.length, 1);
			t.deepEqual(arrResponses[0].bounced, false);
			t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'payment'); }).payload.outputs.find(function (output) { return (output.address === trigger_address); }).amount, 9000);
			fixCache();
			t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
			t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
			t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
			t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
			t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
			t.end();
		});
	});
});

test.cb.serial('AA with generated definition of new AA and immediately sending to this new AA', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { x: 5 }, address: trigger_address };

	var child_aa = ['autonomous agent', {
		bounce_fees: { base: 10000 },
		doc_url: 'https://myapp.com/description.json',
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					init: "{response['received_amount'] = trigger.output[[asset=base]];}",
					outputs: [
						{address: "{trigger.initial_address}", amount: "{min(trigger.output[[asset=base]] - 2000, 5000)}"}
					]
				}
			}
		]
	}];
	var child_aa_address = objectHash.getChash160(child_aa);
	
	var factory_aa = ['autonomous agent', {
		init: `{
			$child_aa = ['autonomous agent', {
				bounce_fees: { base: 10000 },
				doc_url: 'https://myapp.com/description.json',
				messages: [
					{
						app: 'payment',
						payload: {
							asset: 'base',
							init: "{response['received_amount'] = trigger.output[[asset=base]];}",
							outputs: [
								{address: "{trigger.initial_address}", amount: "{min(trigger.output[[asset=base]] - 2000, 5000)}"}
							]
						}
					}
				]
			}];
			$child_aa_address = chash160($child_aa);
		}`,
		messages: [
			{
				app: 'definition',
				payload: {
					definition: `{$child_aa}`
				}
			},
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [{address: `{$child_aa_address}`, amount: 8000}]
				}
			},
			{
				app: 'state',
				state: `{
					var['child_aa1'] = $child_aa_address;
					var['child_aa2'] = unit[response_unit].messages[[.app='definition']].payload.address;
				}`
			}
		]
	}];

	validateAA(factory_aa, err => {
		t.deepEqual(err, null);

		var factory_address = objectHash.getChash160(factory_aa);
		addAA(factory_aa);
		
		aa_composer.dryRunPrimaryAATrigger(trigger, factory_address, factory_aa, (arrResponses) => {
			t.deepEqual(arrResponses.length, 2);
			t.deepEqual(arrResponses[0].bounced, false);
			t.deepEqual(arrResponses[0].updatedStateVars[factory_address].child_aa1.value, child_aa_address);
			t.deepEqual(arrResponses[0].updatedStateVars[factory_address].child_aa2.value, child_aa_address);
			t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'definition'); }).payload.definition, child_aa);
			t.deepEqual(arrResponses[1].objResponseUnit.messages.find(function (message) { return (message.app === 'payment'); }).payload.outputs.find(function (output) { return (output.address === trigger_address); }).amount, 5000);
			fixCache();
			t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
			t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
			t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
			t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
			t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
			t.end();
		});
	});
});

test.cb.serial('trying to modify a var conditionally frozen in an earlier formula', t => {
	var trigger = { outputs: { base: 10000 }, data: { x: 333 } };
	var aa = ['autonomous agent', {
		init: `{
			$x={a:9};
			if (true)
				freeze($x);
		}`,
		messages: [
			{
				app: 'state',
				state: `{
					$x.b = 8;
				}`
			}
		]
	}];
	var address = objectHash.getChash160(aa);
	addAA(aa);
	
	aa_composer.dryRunPrimaryAATrigger(trigger, address, aa, (arrResponses) => {
		t.deepEqual(arrResponses.length, 1);
		t.deepEqual(arrResponses[0].aa_address, address);
		t.deepEqual(arrResponses[0].bounced, true);
		t.deepEqual(arrResponses[0].response_unit, null);
		t.deepEqual(arrResponses[0].objResponseUnit, null);
		t.deepEqual(arrResponses[0].response.error, {
		"message": "variable x is frozen",
		"formattedContext": "$x",
		"codeLines": [
			{
			"lineNumber": 2,
			"formula": "$x.b = 8;"
			}
		],
		"trace": [
			{
			"type": "aa",
			"aa": "RA4ZRKEOA64ICJRVVYM4OFTX4EKEFLMX",
			"xpath": "/messages/0/state",
			"line": 2
			}
		]
		});
		fixCache();
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
		t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
		t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
		t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
		t.end();
	});
});

test.cb.serial('calling a remote function', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { x: 5 }, address: trigger_address };

	var remote_aa = ['autonomous agent', {
		bounce_fees: { base: 10000 },
		doc_url: 'https://myapp.com/description.json',
		getters: `{
			$f = ($x) => {
				{
					sq: $x^2,
					this: this_address,
					bal: balance[base]
				}
			};
		}`,
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					init: "{response['received_amount'] = trigger.output[[asset=base]];}",
					outputs: [
						{address: "{trigger.initial_address}", amount: "{min(trigger.output[[asset=base]] - 2000, 5000)}"}
					]
				}
			}
		]
	}];
	var remote_aa_address = objectHash.getChash160(remote_aa);
	
	var aa = ['autonomous agent', {
		init: `{
			$ret = ${remote_aa_address}.$f(trigger.data.x);
		}`,
		messages: [
			{
				app: 'state',
				state: `{
					var['sq'] = $ret.sq;
					var['this'] = $ret.this;
					var['bal'] = $ret.bal;
				}`
			}
		]
	}];

	validateAA(remote_aa, async err => {
		t.deepEqual(err, null);
		await asyncAddAA(remote_aa);

		validateAA(aa, async err => {
			t.deepEqual(err, null);

			var aa_address = objectHash.getChash160(aa);
			await asyncAddAA(aa);
			
			aa_composer.dryRunPrimaryAATrigger(trigger, aa_address, aa, (arrResponses) => {
				t.deepEqual(arrResponses.length, 1);
				t.deepEqual(arrResponses[0].bounced, false);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].sq.value, 25);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].this.value, remote_aa_address);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].bal.value, 0);
				fixCache();
				t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
				t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
				t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
				t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
				t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
				t.end();
			});
		});
	});
});

test.cb.serial('calling a remote function in a parameterized AA', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";

	var remote_base_aa = ['autonomous agent', {
		bounce_fees: { base: 10000 },
		doc_url: 'https://myapp.com/description.json',
		getters: `{
			$a = 10;
			$f = ($x) => {
				{
					sq: $x^2,
					this: this_address,
					bal: balance[base],
					fee: params.fee,
					vvv: params.vvv,
					ss: storage_size,
					ts: timestamp,
					mci: mci,
					a: $a,
				}
			};
			$g = $x => $x*2;
		}`,
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					init: "{response['received_amount'] = trigger.output[[asset=base]];}",
					outputs: [
						{address: "{trigger.initial_address}", amount: "{min(trigger.output[[asset=base]] - 2000, 5000)}"}
					]
				}
			}
		]
	}];
	var remote_base_aa_address = objectHash.getChash160(remote_base_aa);
	
	var remote_aa = ['autonomous agent', {
		base_aa: remote_base_aa_address,
		params: {
			vvv: "fff",
			fee: 0.02,
		}
	}];
	var remote_aa_address = objectHash.getChash160(remote_aa);
	
	var trigger = { outputs: { base: 10000 }, data: { x: 5, aa: remote_aa_address }, address: trigger_address };

	var aa = ['autonomous agent', {
		init: `{
			$remote_aa = '${remote_aa_address}';
			$remote_base_aa_address = '${remote_base_aa_address}';
			$ret = $remote_aa.$f(trigger.data.x);  // complexity: 3
			$ret2 = ($remote_aa || '')#${remote_base_aa_address}.$f(trigger.data.x); // complexity: 3
			$ret3 = 1 + trigger.data.aa#$remote_base_aa_address.$g(trigger.data.x);  // complexity: 1
		}`,
		messages: [
			{
				app: 'state',
				// complexity: 11
				state: `{
					var['sq'] = $ret.sq;
					var['sq2'] = $ret2.sq;
					var['ret3'] = $ret3;
					var['this'] = $ret.this;
					var['bal'] = $ret.bal;
					var['fee'] = $ret.fee;
					var['vvv'] = $ret.vvv;
					var['ss'] = $ret.ss;
					var['ts'] = $ret.ts;
					var['mci'] = $ret.mci;
					var['a'] = $ret.a;
				}`
			}
		]
	}];
	var aa_address = objectHash.getChash160(aa);

	validateAA(remote_base_aa, async err => {
		t.deepEqual(err, null);
		await asyncAddAA(remote_base_aa);

		validateAA(remote_aa, async err => {
			t.deepEqual(err, null);
			await asyncAddAA(remote_aa);
			await db.query("UPDATE aa_addresses SET storage_size=100 WHERE address=?", [remote_aa_address]);
			var objLastStableMcUnitProps = await storage.readLastStableMcUnitProps(db);

			validateAA(aa, async (err, res) => {
				t.deepEqual(err, null);
				t.deepEqual(res.complexity, 18);
				await asyncAddAA(aa);
				
				aa_composer.dryRunPrimaryAATrigger(trigger, aa_address, aa, (arrResponses) => {
					t.deepEqual(arrResponses.length, 1);
					t.deepEqual(arrResponses[0].bounced, false);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].sq.value, 25);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].sq2.value, 25);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].ret3.value, 11);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].this.value, remote_aa_address);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].bal.value, 0);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].fee.value, 0.02);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].vvv.value, 'fff');
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].ss.value, 100);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].ts.value, objLastStableMcUnitProps.timestamp);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].mci.value, objLastStableMcUnitProps.main_chain_index);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].a.value, 10);
					fixCache();
					t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
					t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
					t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
					t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
					t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
					t.end();
				});
			});
		});
	});
});

test.cb.serial('executed ops are limited at run time, including the ops of remote getters', t => {
	const trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";

	// about 1000 ops and complexity 0
	let body = '';
	for (let i = 0; i < 50; i++)
		body += `$x${i} = ${'abs('.repeat(20)}1${')'.repeat(20)};\n`;
	const remote_aa = ['autonomous agent', {
		getters: `{
			$g = () => {
				${body}
				$x0
			};
		}`,
		messages: [
			{
				app: 'state',
				state: `{
				}`
			}
		]
	}];
	const remote_aa_address = objectHash.getChash160(remote_aa);

	// the getter's address is not known at definition time, so each call is charged only 20 ops by validation
	let calls = '';
	for (let i = 0; i < 15; i++)
		calls += `if (trigger.data.n > ${i}) $r${i} = trigger.data.aa#0.$g();\n`;
	const aa = ['autonomous agent', {
		init: `{
			${calls}
		}`,
		messages: [
			{
				app: 'state',
				state: `{
					var['done'] = 1;
				}`
			}
		]
	}];
	const aa_address = objectHash.getChash160(aa);
	const clone = obj => JSON.parse(JSON.stringify(obj)); // a dry run replaces the formulas in the definition it is given

	validateAA(remote_aa, async (err, res) => {
		t.deepEqual(err, null);
		await asyncAddAA(remote_aa);

		validateAA(aa, async (err, res) => {
			t.deepEqual(err, null);
			t.true(res.count_ops < 1000);
			await asyncAddAA(aa);

			const few = { outputs: { base: 10000 }, data: { n: 5, aa: remote_aa_address }, address: trigger_address };
			aa_composer.dryRunPrimaryAATrigger(few, aa_address, clone(aa), (arrResponses) => {
				t.deepEqual(arrResponses.length, 1);
				t.deepEqual(arrResponses[0].bounced, false);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].done.value, 1);

				const many = { outputs: { base: 10000 }, data: { n: 15, aa: remote_aa_address }, address: trigger_address };
				aa_composer.dryRunPrimaryAATrigger(many, aa_address, clone(aa), (arrResponses) => {
					t.deepEqual(arrResponses.length, 1);
					t.deepEqual(arrResponses[0].bounced, true);
					t.regex(JSON.stringify(arrResponses[0].response.error), /too many executed ops/);

					// not limited before the upgrade
					const restoreFixMci = constants.pemCurvesFixMci;
					constants.pemCurvesFixMci = 100000;
					aa_composer.dryRunPrimaryAATrigger(many, aa_address, clone(aa), (arrResponses) => {
						constants.pemCurvesFixMci = restoreFixMci;
						t.deepEqual(arrResponses.length, 1);
						t.deepEqual(arrResponses[0].bounced, false);
						fixCache();
						t.end();
					});
				});
			});
		});
	});
});

test.cb.serial('calling a remote function in a parameterized AA with unknown base AA', t => {	
	
	var aa = ['autonomous agent', {
		init: `{
			$ret = trigger.data.aa#I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT.$g(trigger.data.x);
		}`,
		messages: [
			{
				app: 'state',
				state: `{
				}`
			}
		]
	}];

	validateAA(aa, async (err, res) => {
		t.regex(err, /no such getter: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT"\.\$g\(\)/);
		t.end();
	});
});

test.cb.serial('calling a remote function in a parameterized AA with unmatching base AA', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";

	var remote_base_aa = ['autonomous agent', {
		getters: `{
			$g = $x => $x*2;
		}`,
		messages: [
			{
				app: 'state',
				state: `{
				}`
			}
		]
	}];
	var remote_base_aa_address = objectHash.getChash160(remote_base_aa);
	
	var remote_base_aa2 = ['autonomous agent', {
		getters: `{
			$g = $x => $x*4;
		}`,
		messages: [
			{
				app: 'state',
				state: `{
				}`
			}
		]
	}];
	var remote_base_aa2_address = objectHash.getChash160(remote_base_aa2);
	
	var remote_aa = ['autonomous agent', {
		base_aa: remote_base_aa_address,
		params: {
			vvv: "fff",
			fee: 0.02,
		}
	}];
	var remote_aa_address = objectHash.getChash160(remote_aa);
	
	var trigger = { outputs: { base: 10000 }, data: { x: 5, aa: remote_aa_address }, address: trigger_address };

	var aa = ['autonomous agent', {
		init: `{
			$ret = trigger.data.aa#${remote_base_aa2_address}.$g(trigger.data.x);
		}`,
		messages: [
			{
				app: 'state',
				state: `{
				}`
			}
		]
	}];
	var aa_address = objectHash.getChash160(aa);

	validateAA(remote_base_aa, async err => {
		t.deepEqual(err, null);
		await asyncAddAA(remote_base_aa);
		await asyncAddAA(remote_base_aa2);

		validateAA(remote_aa, async err => {
			t.deepEqual(err, null);
			await asyncAddAA(remote_aa);
			await db.query("UPDATE aa_addresses SET storage_size=100 WHERE address=?", [remote_aa_address]);

			validateAA(aa, async (err, res) => {
				t.deepEqual(err, null);
				await asyncAddAA(aa);
				
				aa_composer.dryRunPrimaryAATrigger(trigger, aa_address, aa, (arrResponses) => {
					t.deepEqual(arrResponses.length, 1);
					t.deepEqual(arrResponses[0].bounced, true);
					t.regex(JSON.stringify(arrResponses[0].response.error), /is not base AA for remote AA/);
					t.end();
				});
			});
		});
	});
});

test.cb.serial('calling a chain of remote functions', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { x: 5 }, address: trigger_address };

	var remote_aa = ['autonomous agent', {
		bounce_fees: { base: 10000 },
		doc_url: 'https://myapp.com/description.json',
		getters: `{
			$a = 10;
			$f = ($x) => {
				{
					sq: $x^2,
					this: this_address,
					bal: balance[base],
					ss: storage_size,
					ts: timestamp,
					mci: mci,
					a: $a,
				}
			};
		}`,
		messages: [
			{
				app: 'state',
				state: `{
					var['d'] = 100;
				}`
			}
		]
	}];
	var remote_aa_address = objectHash.getChash160(remote_aa);
	
	var remote_intermediary_aa = ['autonomous agent', {
		getters: `{
			$a = 20;
			$origin_aa = '${remote_aa_address}';
			$h = ($x) => {
				3*$x
			};
			$g = ($x) => {
				$origin_aa2 = '${remote_aa_address}' || '';
				$ret = $origin_aa2#3.$f($x); // actual complexity: 2
				$ret.origin_aa = $origin_aa;
				{
					origin: $ret,
					this: this_address,
					bal: balance[base],
					ss: storage_size,
					ts: timestamp,
					mci: mci,
					h: $h($x)
				}
			};
		}`,
		init: `{
			$x = 50;
		}`,
		messages: [
			{
				app: 'state',
				state: `{
					var['d'] = $x;
				}`
			}
		]
	}];
	var remote_intermediary_aa_address = objectHash.getChash160(remote_intermediary_aa);
	
	var aa = ['autonomous agent', {
		getters: `{
			$g = ($x) => {$x^2};
			$remote_aa = '${remote_intermediary_aa_address}';
		}`,
		init: `{
			$a = 30;
			$f = 6;
			$h = 7;
			$ret = $remote_aa.$g(trigger.data.x); // 6
		}`,
		messages: [
			{
				app: 'state',
				state: `{
					var['origin_sq'] = $ret.origin.sq;
					var['origin_this'] = $ret.origin.this;
					var['origin_bal'] = $ret.origin.bal;
					var['origin_ss'] = $ret.origin.ss;
					var['origin_ts'] = $ret.origin.ts;
					var['origin_mci'] = $ret.origin.mci;
					var['origin_a'] = $ret.origin.a;
					var['origin_origin_aa'] = $ret.origin.origin_aa;
					var['this'] = $ret.this;
					var['bal'] = $ret.bal;
					var['ss'] = $ret.ss;
					var['ts'] = $ret.ts;
					var['mci'] = $ret.mci;
					var['h'] = $ret.h;
					var['mul'] = $remote_aa.$h(2.5); // string or number?
					var['g'] = $g(3);
				}`
			}
		]
	}];
	var aa_address = objectHash.getChash160(aa);

	validateAA(remote_aa, async err => {
		t.deepEqual(err, null);
		await asyncAddAA(remote_aa);

		validateAA(remote_intermediary_aa, async (err, res) => {
			t.deepEqual(err, null);
			t.deepEqual(res.complexity, 1);
			await asyncAddAA(remote_intermediary_aa);

			await db.query("UPDATE aa_addresses SET storage_size=100 WHERE address=?", [remote_aa_address]);
			await db.query("UPDATE aa_addresses SET storage_size=200 WHERE address=?", [remote_intermediary_aa_address]);
			var objLastStableMcUnitProps = await storage.readLastStableMcUnitProps(db);
			var ts = objLastStableMcUnitProps.timestamp;
			var mci = objLastStableMcUnitProps.main_chain_index;

			validateAA(aa, async (err, res) => {
				t.deepEqual(err, null);
				t.deepEqual(res.complexity, 24);
				await asyncAddAA(aa);
				
				aa_composer.dryRunPrimaryAATrigger(trigger, aa_address, aa, (arrResponses) => {
					t.deepEqual(arrResponses.length, 1);
					t.deepEqual(arrResponses[0].bounced, false);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].origin_sq.value, 25);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].origin_this.value, remote_aa_address);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].origin_bal.value, 0);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].origin_ss.value, 100);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].origin_ts.value, ts);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].origin_mci.value, mci);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].origin_a.value, 10);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].origin_origin_aa.value, remote_aa_address);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].this.value, remote_intermediary_aa_address);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].bal.value, 0);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].ss.value, 200);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].ts.value, ts);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].mci.value, mci);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].h.value, 15);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].mul.value, 7.5);
					t.deepEqual(arrResponses[0].updatedStateVars[aa_address].g.value, 9);
					fixCache();
					t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
					t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
					t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
					t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
					t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
					t.end();
				});
			});
		});
	});
});

test.cb.serial('map/reduce with a remote function', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { x: 5 }, address: trigger_address };

	var remote_aa = ['autonomous agent', {
		getters: `{
			$f = $x => $x^2;
			$g = $x, $y => $x + 2*$y;
			$h = $x, $y => $x||$y;
			$r = $acc, $x => $x + $acc;
		}`,
		init: `{
			bounce("library only");
		}`,
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: "{trigger.address}", amount: 10}
					]
				}
			}
		]
	}];
	var remote_aa_address = objectHash.getChash160(remote_aa);
	
	var aa = ['autonomous agent', {
		init: `{
			$remote_aa = '${remote_aa_address}';
			$remote_aa2 = '' || '${remote_aa_address}';
			$c = 0;
			$ar = [3, 5, 7];
			$o = {c: 2, a: 5, b: 9};
			$ar2 = map($ar, 3, $remote_aa.$f); // 6
			$ar3 = map($ar, 3, ($remote_aa || '')#0.$g); // 3
			$o2 = map($o, 3, $remote_aa.$f); // 6
			$o3 = map($o, 3, $remote_aa.$h); // 3
			$acc = reduce($o, 3, $remote_aa2#$c.$r, 0); // 3
		}`,
		messages: [
			{
				app: 'state',
				state: `{
					var['0'] = $ar2[0];
					var['1'] = $ar2[1];
					var['2'] = $ar2[2];
					var['pair0'] = $ar3[0];
					var['pair1'] = $ar3[1];
					var['pair2'] = $ar3[2];
					var['o_a'] = $o2.a;
					var['o_b'] = $o2.b;
					var['o_c'] = $o2.c;
					var['o_pair_a'] = $o3.a;
					var['o_pair_b'] = $o3.b;
					var['o_pair_c'] = $o3.c;
					var['acc'] = $acc;
				}`
			}
		]
	}];

	validateAA(remote_aa, async err => {
		t.deepEqual(err, null);
		console.log('--- val remote', err);
		await asyncAddAA(remote_aa);

		validateAA(aa, async (err, res) => {
			t.deepEqual(err, null);
			t.deepEqual(res.complexity, 34);
			console.log('--- val', err);

			var aa_address = objectHash.getChash160(aa);
			await asyncAddAA(aa);
			
			aa_composer.dryRunPrimaryAATrigger(trigger, aa_address, aa, (arrResponses) => {
				t.deepEqual(arrResponses.length, 1);
				t.deepEqual(arrResponses[0].bounced, false);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address][0].value, 9);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address][1].value, 25);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address][2].value, 49);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].pair0.value, 6);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].pair1.value, 11);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].pair2.value, 16);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].o_a.value, 25);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].o_b.value, 81);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].o_c.value, 4);
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].o_pair_a.value, 'a5');
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].o_pair_b.value, 'b9');
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].o_pair_c.value, 'c2');
				t.deepEqual(arrResponses[0].updatedStateVars[aa_address].acc.value, 16);
				fixCache();
				t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
				t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
				t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
				t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
				t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
				t.end();
			});
		});
	});
});

test.cb.serial('calling a remote function that fails', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { x: 5 }, address: trigger_address };

	var remote_aa = ['autonomous agent', {
		getters: `{
			$f = ($x) => {
				if ($x==5)
					bounce("==5");
			};
		}`,
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: "{trigger.initial_address}", amount: 1000}
					]
				}
			}
		]
	}];
	var remote_aa_address = objectHash.getChash160(remote_aa);
	
	var aa = ['autonomous agent', {
		init: `{
			$ret = ${remote_aa_address}.$f(trigger.data.x);
		}`,
		messages: [
			{
				app: 'state',
				state: `{
					var['ret'] = $ret;
				}`
			}
		]
	}];

	validateAA(remote_aa, async err => {
		t.deepEqual(err, null);
		await asyncAddAA(remote_aa);

		validateAA(aa, async err => {
			t.deepEqual(err, null);

			var aa_address = objectHash.getChash160(aa);
			await asyncAddAA(aa);
			
			aa_composer.dryRunPrimaryAATrigger(trigger, aa_address, aa, (arrResponses) => {
				t.deepEqual(arrResponses.length, 1);
				t.deepEqual(arrResponses[0].bounced, true);
				t.deepEqual(arrResponses[0].response.error, {
				"message": "==5",
				"formattedContext": "",
				"codeLines": [
					{
					"lineNumber": 4,
					"formula": "bounce(\"==5\");"
					}
				],
				"trace": [
					{
					"type": "aa",
					"aa": "ZAQI55OLQYXSHH5W3YSKN43WFRH4HA62",
					"xpath": "/init",
					"line": 2
					},
					{
					"type": "getter",
					"aa": "TEHAPNFMCMPUKQKJJJZVHDZEDXVLQXRX",
					"xpath": "/getters",
					"name": "f",
					"line": 4
					}
				]
				});
				fixCache();
				t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
				t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
				t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
				t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
				t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
				t.end();
			});
		});
	});
});

test.cb.serial('invalid selector', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { x: 5 }, address: trigger_address };
	
	var aa = ['autonomous agent', {
		init: `{
			$x = {};
			$x[{a:9}] = 1;
		}`,
		messages: [
			{
				app: 'state',
				state: `{
				}`
			}
		]
	}];


	validateAA(aa, async err => {
		t.deepEqual(err, null);

		var aa_address = objectHash.getChash160(aa);
		await asyncAddAA(aa);
		
		aa_composer.dryRunPrimaryAATrigger(trigger, aa_address, aa, (arrResponses) => {
			t.deepEqual(arrResponses.length, 1);
			t.deepEqual(arrResponses[0].bounced, true);
			t.deepEqual(arrResponses[0].response.error, {
			"message": "result of [\"dictionary\",[[\"a\",\"9\"]]] is not a string or number: {\"a\":9}",
			"formattedContext": "$x",
			"codeLines": [
				{
				"lineNumber": 3,
				"formula": "$x[{a:9}] = 1;"
				}
			],
			"trace": [
				{
				"type": "aa",
				"aa": "KAS6AUAIDWNFOEEZVMFI4ORVHSAQPECP",
				"xpath": "/init",
				"line": 3
				}
			]
			});
			fixCache();
			t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
			t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
			t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
			t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
			t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
			t.end();
		});
	});
});

test.cb.serial('invalid local var name', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { x: 5 }, address: trigger_address };
	
	var aa = ['autonomous agent', {
		init: `{
			$y = \${{valueOf: false, "toString": false}};
		}`,
		messages: [
			{
				app: 'state',
				state: `{
				}`
			}
		]
	}];


	validateAA(aa, async err => {
		t.deepEqual(err, null);

		var aa_address = objectHash.getChash160(aa);
		await asyncAddAA(aa);
		
		aa_composer.dryRunPrimaryAATrigger(trigger, aa_address, aa, (arrResponses) => {
			t.deepEqual(arrResponses.length, 1);
			t.deepEqual(arrResponses[0].bounced, true);
			t.deepEqual(arrResponses[0].response.error, {
			"message": "local var name must be string, evaluated to {\"obj\":{\"valueOf\":false,\"toString\":false},\"frozen\":false} (object)",
			"formattedContext": "$dictionary",
			"codeLines": [
				{
				"lineNumber": 2,
				"formula": "$y = ${{valueOf: false, \"toString\": false}};"
				}
			],
			"trace": [
				{
				"type": "aa",
				"aa": "WQ67BL4FBLF2LALEH3WRVF674U75HLP2",
				"xpath": "/init",
				"line": 2
				}
			]
			});
			fixCache();
			t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
			t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
			t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
			t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
			t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
			t.end();
		});
	});
});

test.cb.serial('invalid state var name', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { x: 5 }, address: trigger_address };
	
	var aa = ['autonomous agent', {
		init: `{
		}`,
		messages: [
			{
				app: 'state',
				state: `{
					var[{valueOf: false, "toString": false}] = 1;
				}`
			}
		]
	}];


	validateAA(aa, async err => {
		t.deepEqual(err, null);

		var aa_address = objectHash.getChash160(aa);
		await asyncAddAA(aa);
		
		aa_composer.dryRunPrimaryAATrigger(trigger, aa_address, aa, (arrResponses) => {
			t.deepEqual(arrResponses.length, 1);
			t.deepEqual(arrResponses[0].bounced, true);
			t.deepEqual(arrResponses[0].response.error, {
			"message": "assignment: state var name must be string, dictionary,valueOf,false,toString,false evaluated to {\"obj\":{\"valueOf\":false,\"toString\":false},\"frozen\":false} (object)",
			"formattedContext": "var[dictionary]",
			"codeLines": [
				{
				"lineNumber": 2,
				"formula": "var[{valueOf: false, \"toString\": false}] = 1;"
				}
			],
			"trace": [
				{
				"type": "aa",
				"aa": "ECFK3PAQXJJYWM6RWLXZN3Q653427I3E",
				"xpath": "/messages/0/state",
				"line": 2
				}
			]
			});
			fixCache();
			t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
			t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
			t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
			t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
			t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
			t.end();
		});
	});
});

test.cb.serial('cases in payload with falsy value', t => {
	var trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";
	var trigger = { outputs: { base: 10000 }, data: { x: 5 }, address: trigger_address };
	
	var aa = ['autonomous agent', {
		messages: [{
			app: 'data',
			payload: {
				key: {
					cases: [
						{ key: 0 }
					]
				}
			}
		}]
	}];


	validateAA(aa, async err => {
		t.deepEqual(err, null);

		var aa_address = objectHash.getChash160(aa);
		await asyncAddAA(aa);
		
		aa_composer.dryRunPrimaryAATrigger(trigger, aa_address, aa, (arrResponses) => {
			t.deepEqual(arrResponses.length, 1);
			t.deepEqual(arrResponses[0].bounced, false);
			t.deepEqual(arrResponses[0].objResponseUnit.messages.find(function (message) { return (message.app === 'data'); }).payload, { key: 0 });
			fixCache();
			t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
			t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
			t.deepEqual(storage.assocUnstableMessages, old_cache.assocUnstableMessages);
			t.deepEqual(storage.assocBestChildren, old_cache.assocBestChildren);
			t.deepEqual(storage.assocStableUnitsByMci, old_cache.assocStableUnitsByMci);
			t.end();
		});
	});
});

test.cb.serial('getter argument names vs a falsy local named argN in the getters formula', t => {
	const trigger = { outputs: { base: 40000 }, data: {}, address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };

	// arguments of a remote getter call are passed in locals named arg1, arg2, ...
	const remote_aa = ['autonomous agent', {
		bounce_fees: { base: 10000 },
		getters: `{
			$arg1 = false;
			$f = ($x) => $arg1 ? 'arg1 overwritten, x=' || $x : 'arg1 intact, x=' || $x;
		}`,
		messages: [{ app: 'payment', payload: { asset: 'base', outputs: [{ address: "{trigger.address}", amount: "{trigger.output[[asset=base]] - 2000}" }] } }]
	}];
	const remote_aa_address = objectHash.getChash160(remote_aa);

	const aa = ['autonomous agent', {
		init: `{ $r = ${remote_aa_address}.$f(7); }`,
		messages: [
			{ app: 'data', payload: { r: "{$r}" } },
			{ app: 'state', state: `{ var['r'] = $r; }` }
		]
	}];
	const aa_address = objectHash.getChash160(aa);

	// the definition is modified while composing the response, pass a copy to each run
	const run = () => new Promise(resolve => aa_composer.dryRunPrimaryAATrigger(trigger, aa_address, _.cloneDeep(aa), arrResponses => {
		t.deepEqual(arrResponses.length, 1);
		t.deepEqual(arrResponses[0].bounced, false);
		const r = arrResponses[0].objResponseUnit.messages.find(message => message.app === 'data').payload.r;
		t.deepEqual(arrResponses[0].updatedStateVars[aa_address].r.value, r);
		fixCache();
		t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
		resolve({ r, response_unit: arrResponses[0].response_unit });
	}));

	validateAA(remote_aa, async err => {
		t.deepEqual(err, null);
		await asyncAddAA(remote_aa); // the getter has to be known before the caller is validated
		validateAA(aa, async err => {
			t.deepEqual(err, null);
			await asyncAddAA(aa);
			const fix_mci = constants.pemCurvesFixMci;
			try {
				// after the fix, the taken name is skipped and the argument goes to arg2
				t.deepEqual(fix_mci, 0);
				const after = await run();
				t.deepEqual(after.r, 'arg1 intact, x=7');

				// before the fix, $arg1 is overwritten with the argument and the getter sees the new value
				constants.pemCurvesFixMci = Infinity;
				const before = await run();
				t.deepEqual(before.r, 'arg1 overwritten, x=7');
				t.notDeepEqual(before.response_unit, after.response_unit);
			}
			finally {
				constants.pemCurvesFixMci = fix_mci;
			}
			t.end();
		});
	});
});

test.serial('storage size is checked against a zero byte balance when the AA has never held bytes', async t => {
	const trigger_address = "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT";

	// a chain of 4 AA responses
	// 1. define asset, save var['asset'] state var, and send bytes to bouncer AA
	// 2. bouncer reflects the bytes back
	// 3. the 1st AA acts again and issues the asset to the storing AA, without any bytes
	// 4. the storing AA, which has no bytes at all, saves a state var larger than the 60 bytes that are free

	const storing_aa = ['autonomous agent', {
		messages: [
			{
				app: 'state',
				state: `{
					var['a_long_enough_name_of_the_state_variable'] = 'a value that is long enough to take the storage size over 60 bytes';
				}`
			}
		]
	}];
	const storing_address = objectHash.getChash160(storing_aa);
	await asyncAddAA(storing_aa);

	const bouncer_aa = ['autonomous agent', {
		messages: [
			{
				app: 'payment',
				payload: {
					asset: 'base',
					outputs: [
						{address: "{trigger.address}", amount: "{trigger.output[[asset=base]] - 1000}"}
					]
				}
			},
		]
	}];
	const bouncer_address = objectHash.getChash160(bouncer_aa);
	await asyncAddAA(bouncer_aa);

	const asset_aa = ['autonomous agent', {
		messages: {
			cases: [
				{
					if: "{trigger.data.define}",
					messages: [
						{
							app: 'asset',
							payload: {
								cap: 1e6,
								is_private: false,
								is_transferrable: true,
								auto_destroy: false,
								fixed_denominations: false,
								issued_by_definer_only: true,
								cosigned_by_definer: false,
								spender_attested: false,
							}
						},
						{
							app: 'payment',
							payload: {
								asset: 'base',
								outputs: [
									{address: bouncer_address, amount: "{trigger.output[[asset=base]] - 1000}"}
								]
							}
						},
						{
							app: 'state',
							state: `{
								var['asset'] = response_unit;
							}`
						}
					]
				},
				{
					if: `{trigger.address == '${bouncer_address}' AND var['asset']}`,
					messages: [{
						app: 'payment',
						payload: {
							asset: "{var['asset']}",
							outputs: [
								{address: storing_address, amount: "{asset[var['asset']].cap}"}
							]
						}
					}]
				},
			]
		}
	}];
	const asset_address = objectHash.getChash160(asset_aa);
	await asyncAddAA(asset_aa);

	const dryRun = () => aa_composer.dryRunPrimaryAATrigger({ outputs: { base: 10000 }, data: { define: true }, address: trigger_address }, asset_address, _.cloneDeep(asset_aa));

	// after the fix, the missing byte balance is 0, which is below the new storage size, and the whole chain bounces
	const arrResponses = await dryRun();
	t.deepEqual(arrResponses.length, 1);
	t.deepEqual(arrResponses[0].bounced, true);
	t.regex(JSON.stringify(arrResponses[0].response.error), /byte balance 0 would drop below new storage size/);

	// before the fix, the byte balance was undefined and the check was skipped
	const fixMci = constants.pemCurvesFixMci;
	constants.pemCurvesFixMci = Infinity;
	try {
		const arrOldResponses = await dryRun();
		t.deepEqual(arrOldResponses.length, 4);
		t.deepEqual(arrOldResponses[3].aa_address, storing_address);
		t.deepEqual(arrOldResponses[3].bounced, false);
		t.truthy(arrOldResponses[0].updatedStateVars[storing_address].a_long_enough_name_of_the_state_variable);
	}
	finally {
		constants.pemCurvesFixMci = fixMci;
	}
	fixCache();
	t.deepEqual(storage.assocUnstableUnits, old_cache.assocUnstableUnits);
	t.deepEqual(storage.assocStableUnits, old_cache.assocStableUnits);
});

test.cb.serial('a trigger object for a dry run must be well-formed like a real trigger', t => {
	const address = 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU';
	const check = (data, cb) => aa_composer.validateAATriggerObject({ address, outputs: { base: 10000 }, data }, cb);
	check({ s: 'ok � \u{1F600}' }, err => {
		t.falsy(err);
		check({ s: 'lone \ud800' }, err => {
			t.is(err, "trigger is not well-formed");
			check({ nested: [{ 'key \udc00': 1 }] }, err => {
				t.is(err, "trigger is not well-formed");
				check({ s: 'null \0 char' }, err => {
					t.is(err, "trigger is not well-formed");
					t.end();
				});
			});
		});
	});
});
