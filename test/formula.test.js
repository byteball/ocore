var shell = require('child_process').execSync;
var spawnSync = require('child_process').spawnSync;
var path = require('path');
var crypto = require('crypto');
var Mnemonic = require('bitcore-mnemonic');
var _ = require('lodash');

var constants = require("../constants.js");
constants.aa2UpgradeMci = 0;
constants.aa3UpgradeMci = 0;
constants.v4UpgradeMci = 0;
constants.pemCurvesFixMci = 0;

var objectHash = require("../object_hash.js");
var chash = require("../chash.js");
var merkle = require('../merkle.js');
var ecdsaSig = require('../signature.js');
var desktop_app = require('../desktop_app.js');
desktop_app.getAppDataDir = function() { return __dirname + '/.testdata-' + path.basename(__filename); }

// cleanup, if last time failed
var dst_dir = __dirname + '/.testdata-' + path.basename(__filename);
shell('rm -rf ' + dst_dir);

var Decimal = require('decimal.js');
var nearley = require('nearley');
var oscriptGrammar = require('../formula/grammars/oscript.js');
var formulaParser = require('../formula/index');
var formulaCommon = require('../formula/common.js');
var test = require('ava');
require('./_init_datafeeds.js');
var db = require("../db");
var storage = require("../storage");

var readGetterProps = function (aa_address, func_name, cb) {
	storage.readAAGetterProps(db, aa_address, func_name, null, cb);
};

function validateFormula(formula, _opts, cb) {
	var opts = { formula, complexity: 0, mci: Number.MAX_SAFE_INTEGER, readGetterProps, locals: {} };
	if (_opts)
		Object.assign(opts, _opts);
	formulaParser.validate(opts, cb);
}

function evalFormula(conn, formula, messages, objValidationState, address, callback){
	formulaParser.validate({ formula: formula, complexity: 1, count_ops: 0, mci: objValidationState.last_ball_mci, readGetterProps, locals: {} }, function (res) {
		console.log('validation: ', res);
		if (res.error)
			return callback(null);
		if (res.complexity > 100)
			return callback(null);
		var opts = {
			conn: conn,
			formula: formula,
			messages: messages,
			objValidationState: _.clone(objValidationState),
			address: address
		};
		formulaParser.evaluate(opts, [], '', function (err, eval_res) {
			if (err)
				console.log("evaluation error: ", err);
			callback(eval_res);
		});
	});
}

function evalAAFormula(conn, formula, trigger, objValidationState, address, callback){
	formulaParser.validate({ formula: formula, complexity: 1, count_ops: 0, bAA: true, mci: objValidationState.last_ball_mci, readGetterProps, locals: {} }, function(validation_res){
		if (validation_res.error) {
			console.log("validation failed", validation_res);
			return callback(null);
		}
		if (validation_res.complexity > 100) {
			console.log('test: complexity exceeded: ' + validation_res.complexity);
			return callback(null, validation_res.complexity);
		}
		var opts = {
			conn: conn,
			formula: formula,
			trigger: trigger,
			objValidationState: _.clone(objValidationState),
			address: address
		};
		formulaParser.evaluate(opts, [], '', function (err, eval_res) {
			if (err)
				console.log("evaluation error: ", err);
			callback(eval_res, validation_res.complexity, validation_res.count_ops);
		});
	});
}

function evalFormulaWithVars(opts, callback) {
	var val_locals = {};
	for (var name in opts.locals)
		val_locals[name] = 'assigned';
	var val_opts = {
		formula: opts.formula,
		complexity: 1,
		count_ops: 0,
		bAA: true,
		bStateVarAssignmentAllowed: opts.bStateVarAssignmentAllowed,
		bStatementsOnly: opts.bStatementsOnly,
		bGetters: opts.bGetters,
		mci: opts.objValidationState.last_ball_mci,
		readGetterProps: readGetterProps,
		locals: val_locals,
	};
	formulaParser.validate(val_opts, function(validation_res){
		if (validation_res.error) {
			console.log("validation failed", validation_res);
			return callback(null);
		}
		if (validation_res.complexity > 100) {
			console.log('test: complexity exceeded: ' + validation_res.complexity);
			return callback(null, validation_res.complexity);
		}
		opts.objValidationState = _.clone(opts.objValidationState);
		formulaParser.evaluate(opts, [], '', function (err, eval_res) {
			if (err)
				console.log("evaluation error: ", err);
			callback(eval_res, validation_res.complexity, validation_res.count_ops, val_locals);
		});
	});
}

// parses formula text directly with the compiled grammar, bypassing validate()/evaluate()
function parseWithGrammar(formula) {
	var parser = new nearley.Parser(nearley.Grammar.fromCompiled(oscriptGrammar));
	parser.feed(formula);
	return parser.results;
}

var objValidationState = {
	last_ball_mci: 1000,
	last_ball_timestamp: 1.5e9,
	mc_unit: "oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0=",
	storage_size: 200,
	assocBalances: {},
	number_of_responses: 0,
	arrPreviousAAResponses: [],
	arrAugmentedMessages: [{
		"app": "payment",
		"payload_location": "inline",
		"payload_hash": "2p893QLyyaUi0Nw5IWGjRtocjAksxpiFvXYuBRwPTZI=",
		"payload": {
			"outputs": [
				{"address": "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", "amount": 19088},
				{"address": "GFK3RDAPQLLNCMQEVGGD2KCPZTLSG3HN", "amount": 1}
			],
			"inputs": [{
				"unit": "p+U9OB+JOCW5/7hXiRpVw65HwzFprNfj68PCy/7BR6A=",
				"message_index": 0,
				"output_index": 1,
				"type": "transfer",
				"amount": 20000,
				"address": "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU"
			}]
		}
	}],
/*	messages: [{
		"app": "payment",
		"payload_hash": "vHTdyhuQI1jnlAAyc6EGzwVCH0BGFT+dIYrsjTeRV8k=",
		"payload_location": "inline",
		"payload": {
			"inputs": [{
				"unit": "W/6iS75IT8mKJzKyyjz5dKCp9Ux6F7+AUUNq8VLiZ6o=",
				"message_index": 0,
				"output_index": 0
			}],
			"outputs": [
				{"address": "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", "amount": 19088},
				{"address": "GFK3RDAPQLLNCMQEVGGD2KCPZTLSG3HN", "amount": 1}
			]
		}
	}]*/
};


test.after.always(t => {
	console.log('***** formula.test done');
});

test('toOscriptPrecision(0.018600000000000002)', t => {
	var res = formulaCommon.toOscriptPrecision(0.018600000000000002);
	t.deepEqual(res, '0.0186');
});

test('1 + 1', t => {
	evalFormula(null, "1 + 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 2);
	});
});

test('1 - 1', t => {
	evalFormula(null, "1 - 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 0);
	});
});

test('1-1', t => {
	evalFormula(null, "1-1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 0);
	});
});

test('-3 + 1', t => {
	evalFormula(null, "-3 + 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, -2);
	});
});

test('2 * 2', t => {
	evalFormula(null, "2 * 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 4);
	});
});

test('- 2 / 2', t => {
	evalFormula(null, "- 2 / 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, -1);
	});
});

test('2 / 0 infinity', t => {
	evalFormula(null, "2 / 0", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, null);
	});
});

test('2 ^ 4', t => {
	evalFormula(null, "2 ^ 4", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 16);
	});
});

test('-2 ^ 4', t => {
	evalFormula(null, "-2 ^ 4", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, -16);
	});
});

test('2 ^ -2', t => {
	evalFormula(null, "2 ^ -2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, null);
	});
});

test('-2 ^ (-2)', t => {
	evalFormula(null, "-2 ^ (-2)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '-0.25');
	});
});

test('2 ^ 9007199254740992', t => {
	evalFormula(null, "2 ^ 9007199254740992", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, null);
	});
});

test('2 ^ 1.5', t => {
	evalFormula(null, "2 ^ 1.5", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '2.8284271247462');
	});
});

test('2 ^ 1.6', t => {
	evalFormula(null, "2 ^ 1.6", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '3.03143313302079');
	});
});

test('e ^ (4-2.5)', t => {
	evalFormula(null, "e^(4-2.5)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '4.48168907033806');
	});
});

test('222222222 ^ 222222222 infinity', t => {
	evalFormula(null, "222222222 ^ 222222222", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, null);
	});
});

test('222222222 ^ (-222222222) 0', t => {
	evalFormula(null, "222222222 ^ (-222222222)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 0);
	});
});

test('ln(e^2)', t => {
	evalFormula(null, "ln(e^2)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 2);
	});
});

test('e^ln(2)', t => {
	evalFormula(null, "e^ln(2)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 2);
	});
});

test('ln(e^(2+1e-15))', t => {
	evalFormula(null, "ln(e^(2+1e-15))", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 2);
	});
});

test('ln(e^(2+1e-14))', t => {
	evalFormula(null, "ln(e^(2+1e-14))", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '2.00000000000001');
	});
});

test('(2 + 2) * 2', t => {
	evalFormula(null, "(2 + 2) * 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 8);
	});
});

test('2 + 2 * 2', t => {
	evalFormula(null, "2 + 2 * 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 6);
	});
});

test('10 - 5 + 1', t => {
	evalFormula(null, "10 - 5 + 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 6);
	});
});

test('10 - 5 - 2', t => {
	evalFormula(null, "10 - 5 - 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 3);
	});
});

test('40 / 4 / 2', t => {
	evalFormula(null, "40 / 4 / 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 5);
	});
});

test('15 - 5 + 2*3', t => {
	evalFormula(null, "15 - 5 + 2*3", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 16);
	});
});

test('5 - 3*4 + 2*3', t => {
	evalFormula(null, "5 - 3*4 + 2*3", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, -1);
	});
});

test('pi + 2', t => {
	evalFormula(null, "pi + 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '5.14159265358979');
	});
});

test('e + 2', t => {
	evalFormula(null, "e + 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '4.71828182845904');
	});
});


test('sqrt(2)', t => {
	evalFormula(null, "sqrt ( max ( 1 , sqrt(4) ) )", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '1.4142135623731');
	});
});

test('sqrt ternary', t => {
	evalFormula(null, "sqrt ( 1==2 ? 4 : 9 )", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 3);
	});
});

test('abs negative', t => {
	evalFormula(null, "abs(-2)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 2);
	});
});

test('abs positive', t => {
	evalFormula(null, "abs(2.33)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '2.33');
	});
});

test('abs string', t => {
	evalFormula(null, "abs(2 || '')", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 2);
	});
});

test('1 == 1', t => {
	evalFormula(null, "1 == 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('1 != 1', t => {
	evalFormula(null, "1 != 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('1 != 2', t => {
	evalFormula(null, "1 != 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('1 < 2', t => {
	evalFormula(null, "1 < 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('1 > 2', t => {
	evalFormula(null, "1 > 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('1 >= 2', t => {
	evalFormula(null, "2 >= 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('1 <= 2', t => {
	evalFormula(null, "1 <= 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('0 >= 2', t => {
	evalFormula(null, "0 >= 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('3 <= 2', t => {
	evalFormula(null, "3 <= 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('"test" == "test"', t => {
	evalFormula(null, '"test" == "test"', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('"test" != "test"', t => {
	evalFormula(null, '"test" != "test"', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('"test 1" != "test 2"', t => {
	evalFormula(null, '"test 1" != "test 2"', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('"test 2" != "test 2"', t => {
	evalFormula(null, '"test 2" != "test 2"', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('"test 3" == "test 3"', t => {
	evalFormula(null, '"test 3" == "test 3"', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('1 and 1', t => {
	evalFormula(null, "1 and 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('0 and 0', t => {
	evalFormula(null, "0 and 0", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('0 and 1', t => {
	evalFormula(null, "0 and 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('0 or 1', t => {
	evalFormula(null, "0 or 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('1 == 1 and 1 == 1', t => {
	evalFormula(null, "1 == 1 and 1 == 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});
test('1 == 1 and 1 == 2', t => {
	evalFormula(null, "1 == 1 and 1 == 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('1 or 1 and 0', t => {
	evalFormula(null, "1 or 1 and 0", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('1 == 1 or 1 == 2', t => {
	evalFormula(null, "1 == 1 or 1 == 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('1 == 2 or 1 == 2', t => {
	evalFormula(null, "1 == 2 or 1 == 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('1 == 1 or 1 < false', t => {
	evalFormula(null, "1 == 1 or 1 < false", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('1 < false or 1 == 1', t => {
	evalFormula(null, "1 < false or 1 == 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, null);
	});
});

test('1 == 1 and 1 < false', t => {
	evalFormula(null, "1 == 1 and 1 < false", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, null);
	});
});

test('1 == 2 and 1 < false', t => {
	evalFormula(null, "1 == 2 and 1 < false", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('1 == 2 and 2 == 3 and 1 < false', t => {
	evalFormula(null, "1 == 2 and 2== 3 and 1 < false", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test("1 == 2 or 2 == 3 or 1 < false", t => {
	evalFormula(null, "1 == 2 or 2 == 3 or 1 < false", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, null);
	});
});

test('1 == 2 and 2 == 3 and 1 < false and 2 < false', t => {
	evalFormula(null, "1 == 2 and 2 == 3 and 1 < false and 2 < false", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('1 == 2 and 2 == 2 and 1 < false', t => {
	evalFormula(null, "1 == 2 and 2 == 2 and 1 < false", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('10 == 10 ? 1 : 2', t => {
	evalFormula(null, "10 == 10 ? 1 : 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 1);
	});
});

test('10 != 10 ? 1 : 2', t => {
	evalFormula(null, "10 != 10 ? 1 : 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 2);
	});
});

test('10 == 10 ? 1 + 1 : 2 + 2', t => {
	evalFormula(null, "10 == 10 ? 1 + 1 : 2 + 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 2);
	});
});

test('10 != 10 ? 1 + 1 : 2 + 2', t => {
	evalFormula(null, "10 != 10 ? 1 + 1 : 2 + 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 4);
	});
});

test('1000000000000000000000000000000 == 1000000000000000000000000000000', t => {
	evalFormula(null, "1000000000000000000000000000000 == 1000000000000000000000000000000", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('1000000000000000000000000000000 == 1000000000000000000000000000001 excessive precision', t => {
	evalFormula(null, "1000000000000000000000000000000 == 1000000000000000000000000000001", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('min 1,2', t => {
	evalFormula(null, 'min(1,2)', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 1);
	});
});

test('min 1,2,4', t => {
	evalFormula(null, "min(1,2,4)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 1);
	});
});

test('min 2,3,5,7', t => {
	evalFormula(null, "min(2,3,5,7)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 2);
	});
});

test('max 1,2', t => {
	evalFormula(null, "max(1,2)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 2);
	});
});

test('max 1,2 without parens', t => {
	evalFormula(null, "max 1,2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, null);
	});
});

test('max 1,2,4', t => {
	evalFormula(null, "max(1,2,4)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 4);
	});
});
test('max 2,3,5,7', t => {
	evalFormula(null, "max(2,3,5,7)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 7);
	});
});

test('hypot(3, 4)', t => {
	evalFormula(null, 'hypot(3, 4)', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 5);
	});
});

test('hypot no overflow', t => {
	evalFormula(null, 'hypot(3e307, 4e307)*1e-307', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 5);
	});
});

test('ceil 2.5', t => {
	evalFormula(null, "ceil(2.5)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 3);
	});
});

test('ceil 2.5 without parens', t => {
	evalFormula(null, "ceil 2.5", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, null);
	});
});

test('floor 2.5', t => {
	evalFormula(null, 'floor(2.5)', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 2);
	});
});

test('round 2.5', t => {
	evalFormula(null, 'round(2.9)', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 3);
	});
});

test('ceil(2.12345, 3)', t => {
	evalFormula(null, "ceil(2.12345, 3)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '2.124');
	});
});

test('ceil ternary', t => {
	evalFormula(null, "ceil((6==8 OR 3==9) ? 6.777 : 2.12345, 1+1==2 ? 3 : 1)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '2.124');
	});
});

test('floor(2.12345, 3)', t => {
	evalFormula(null, "floor(2.12345, 3)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '2.123');
	});
});

test('round(2.12345, 3)', t => {
	evalFormula(null, "round(2.12345, min(5, 23, 3, 77))", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, '2.123');
	});
});


test("0.1 + 0.2 == 0.3", t => {
	evalFormula(null, "0.1 + 0.2 == 0.3", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test("'test' || 'test'", t => {
	evalFormula(null, "1 || 1 || 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, "111");
	});
});

test("'test' || 'test' and 'test'", t => {
	evalFormula(null, "'test' || 'test' || 'test'", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, "testtesttest");
	});
});


test("'test' || 1 and 'test'", t => {
	evalFormula(null, "'test' || 1 || 'test'", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, "test1test");
	});
});

test("'test' || 1 and 'test'", t => {
	evalFormula(null, "'test' || (1>2 ? 55 : -3+1) || 'test'", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, "test-2test");
	});
});

test("1 == 1", t => {
	evalFormula(null, "1 == 1", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test("\"1\" == \"1\"", t => {
	evalFormula(null, "\"1\" == \"1\"", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test("\"1\" < \"1\"", t => {
	evalFormula(null, "\"1\" < \"1\"", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test("2 == \"2\"", t => {
	evalFormula(null, "2 == \"2\"", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test("\"1\" < 2", t => {
	evalFormula(null, "\"1\" < 2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, null);
	});
});

test("\"bb\" > \"ba\"", t => {
	evalFormula(null, "\"bb\" > \"ba\"", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('formula - amount !=', t => {
	evalFormula(null, 'input[[asset="base" ]].amount != output[[ asset = base , address=GFK3RDAPQLLNCMQEVGGD2KCPZTLSG3HN]].amount', objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
	});
});

test('formula - amount = 1', t => {
	evalFormula(null, "output[[asset = base, amount=1]].amount == 1", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
	});
});

test.cb('formula - datafeed', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU\", feed_name=\"test\", ifseveral=\"last\"]] == 10", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
		t.end();
	});
});

test.cb('datafeed int to string', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU\", feed_name=\"test\", ifseveral=\"last\", type='string']]", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, '10');
		t.end();
	});
});

test.cb('datafeed ifnone', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU\", feed_name=\"nonexistent\", ifseveral=\"last\", ifnone=77]]", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, 77);
		t.end();
	});
});

test.cb('datafeed expr in ifnone', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU\", feed_name=\"nonexistent\", ifseveral=\"last\", ifnone=(1==2)?'6':8]]", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, 8);
		t.end();
	});
});

test.cb('formula - datafeed: formula in feed_name', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWH\"||\"T7XRG6LHJVVTAWU\", feed_name = 1 == 1+1*5 ? \"test2\" : \"tes\" || \"t\", ifseveral=\"last\"]] == 10", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
		t.end();
	});
});

test.cb('formula - datafeed: oracle address from input', t => {
	evalFormula({}, "data_feed[[oracles=input[[asset=base]].address, feed_name=\"test\", ifseveral=\"last\"]] == 10", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
		t.end();
	});
});

test.cb('formula - datafeed: input amount instead of oracle address', t => {
	evalFormula({}, "data_feed[[oracles=input[[asset=base]].amount, feed_name=\"test\", ifseveral=\"last\"]] == 10", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, null);
		t.end();
	});
});

test.cb('formula - datafeed not found', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU\", feed_name=\"test2\", ifseveral=\"last\"]] + 10", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, null);
		t.end();
	});
});

test.cb('formula - datafeed with this_address', t => {
	evalFormula({}, "data_feed[[oracles=\"KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA:\"||this_address, feed_name=\"test\", ifseveral=\"last\", min_mci = 10]] == 10", objValidationState.arrAugmentedMessages, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, true);
		t.end();
	});
});

test.cb('formula - datafeed3 te"st', t => {
	evalFormula({}, 'data_feed[[oracles="MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:"||this_address, feed_name="te\\"st", ifseveral="last", min_mci = 10]] == 11', objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
		t.end();
	});
});

test.cb('formula - datafeed4', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='test', ifseveral=\"last\", min_mci = 10]] == 10", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
		t.end();
	});
});

test.cb('formula - datafeed te\"st', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='te\"st', ifseveral=\"last\", min_mci = 10]] == 11", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
		t.end();
	});
});

test.cb('formula - datafeed te\'st', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='te\\'st', ifseveral=\"last\", min_mci = 10]] == 15", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
		t.end();
	});
});

test.cb('formula - datafeed t,e(s)[],\'t', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='t,e(s)[],\\'t', ifseveral=\"last\", min_mci = 10]] == 20", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
		t.end();
	});
});

test.cb('formula - datafeed +', t => {
	evalFormula({}, "1 + data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='t,e(s)[],\\'t', ifseveral=\"last\", min_mci = 10]]", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, 21);
		t.end();
	});
});

test.cb('formula - datafeed concat', t => {
	evalFormula({}, "1 || data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='t,e(s)[],\\'t', ifseveral=\"last\", min_mci = 10]]", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, "120");
		t.end();
	});
});

test.cb('formula - in datafeed', t => {
	evalFormula({}, "in_data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='test', feed_value > 5, min_mci = 10]]", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
		t.end();
	});
});

test.cb('formula - in datafeed large mci', t => {
	evalFormula({}, "in_data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='test', feed_value > 5, min_mci = 10000]] ? 'yes' : 'no'", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, 'no');
		t.end();
	});
});

test.cb('formula - in datafeed !=', t => {
	evalFormula({}, "in_data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='te\"st', feed_value != 11, min_mci = 10]] ? 'yes' : 'no'", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, 'no');
		t.end();
	});
});

test.cb('formula - not in datafeed', t => {
	evalFormula({}, "in_data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='test', feed_value < 5, min_mci = 10]]", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, false);
		t.end();
	});
});

test.cb('formula - not in datafeed concat', t => {
	evalFormula({}, "60 || in_data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='test', feed_value > 5, min_mci = 10]]", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, "60true");
		t.end();
	});
});

test.cb('formula - not in datafeed ternary true', t => {
	evalFormula({}, "in_data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='test', feed_value > 5, min_mci = 10]] ? 'yes' : 55", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, "yes");
		t.end();
	});
});

test.cb('formula - not in datafeed ternary false', t => {
	evalFormula({}, "in_data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='test', feed_value < 5]] ? 'yes' : 55", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, 55);
		t.end();
	});
});

test.cb('formula - not in datafeed, not ternary false', t => {
	evalFormula({}, "!in_data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='test', feed_value < 5]] ? 'yes' : 55", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, 'yes');
		t.end();
	});
});

test.cb('formula - what value', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='test', what='value']] == 10", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
		t.end();
	});
});

test.cb('formula - what unit', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='test', what='unit']] || 'aaa' == 'unit2aaa'", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, true);
		t.end();
	});
});

test.cb('formula - invalid what', t => {
	evalFormula({}, "data_feed[[oracles=\"MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU:\"||this_address, feed_name='test', what='bbb']] || 'aaa'", objValidationState.arrAugmentedMessages, objValidationState, 'KRPWY2QQBLWPCFK3DZGDZYALSWCOEDWA', res => {
		t.deepEqual(res, null);
		t.end();
	});
});

test('validate 1 + 1', t => {
	validateFormula("1 + 1", 0, res => {
		t.deepEqual(res.error, false);
	})
});

test.cb('validate datafeed ok', t => {
	validateFormula("data_feed[[oracles=this_address, feed_name=\"test\"]]", 0, res => {
		t.deepEqual(res.error, false);
		t.end();
	})
});

test.cb('validate datafeed this_address', t => {
	validateFormula("data_feed[[oracles=this_address||'', feed_name=\"test\"]]", 0, res => {
		t.deepEqual(res.error, false);
		t.end();
	})
});

test.cb('validate datafeed error', t => {
	validateFormula("data_feed[[oracles=this_address]]", 0, res => {
		t.deepEqual(res.error, 'no oracles or feed name');
		t.end();
	})
});

test.cb('validate 1 + datafeed ok', t => {
	validateFormula("1 + data_feed[[oracles=this_address, feed_name=\"test\"]]", 0, res => {
		t.deepEqual(res.error, false);
		t.end();
	});
});

test.cb('validate 1 + datafeed error', t => {
	validateFormula("1 + data_feed[[oracles=this_address]]", 0, res => {
		t.deepEqual(res.error, 'no oracles or feed name');
		t.end();
	})
});

test('validate round ok', t => {
	validateFormula("round(1+1.5)", 0, res => {
		t.deepEqual(res.error, false);
	})
});

test('validate min ok', t => {
	evalFormula(null, "min(1 + (1 + 1) - 1 - (2+3), 2)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, -3);
	})
});

test('max ternary', t => {
	evalFormula(null, "max(2>1 ? 5 : 6, 2)", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 5);
	})
});

test('eval ternary ok', t => {
	evalFormula(null, "1 == 1 ? 'ok' : '!ok'", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 'ok');
	})
});

test.cb('validate max datafeed error only oracles', t => {
	validateFormula("max(data_feed[[oracles=this_address]], 2)", 0, res => {
		t.deepEqual(res.error, 'no oracles or feed name');
		t.end();
	})
});

test('1=1 assignment without var', t => {
	validateFormula("1 = 1", 0, res => {
		t.deepEqual(res.error, 'parse error');
	})
});

test('inp', t => {
	validateFormula("input[[address=this_address, amount>10]].amount", 0, res => {
		t.deepEqual(res.error, false);
	})
});

test('inp', t => {
	validateFormula("input[[address=this_address]].amount == 20000", 0, res => {
		t.deepEqual(res.error, false);
	})
});

test('max ternary input', t => {
	evalFormula(null, "max(2>1 ? 5 : 6, input[[address=this_address]].amount > 10000 ? input[[address=this_address]].amount + 1 : -1, 2)", objValidationState.arrAugmentedMessages, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 20001);
	})
});

test('formula in input', t => {
	evalFormula(null, "input[[address='MXMEKGN37H5QO'||'2AWHT7XRG6LHJVVTAWU', amount=3*10*1000-10000]].amount - 5000", objValidationState.arrAugmentedMessages, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 15000);
	})
});

test('nested output in input', t => {
	evalFormula(null, "input[[address=output[[amount>10*2-6]].address, amount=3*10*1000-10000]].amount - 5000", objValidationState.arrAugmentedMessages, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 15000);
	})
});

test('bad address evaluated from nested output in input', t => {
	evalFormula(null, "input[[address=output[[amount>10*2-6]].amount, amount=3*10*1000-10000]].amount * 5000", objValidationState.arrAugmentedMessages, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
	})
});

test.cb('nested data feed in input', t => {
	evalFormula(null, "input[[address=data_feed[[oracles=this_address, feed_name='test']]==10 ? this_address : 'bad address', amount=3*10*1000-10000]].amount - 5000", objValidationState.arrAugmentedMessages, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 15000);
		t.end();
	})
});

test('trigger quoted asset', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, "trigger.output[[asset='s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=']].amount ", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 777);
	})
});

test('trigger.output with missing asset', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, "trigger.output[[asset='wgkdjKivQ10LUIuuJmINu0iabhDSyPIC1dNddmunPgo=']].amount || trigger.output[[asset='wgkdjKivQ10LUIuuJmINu0iabhDSyPIC1dNddmunPgo=']].asset", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, "0none");
	})
});

test('trigger.output.amount with ambiguous asset', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777, 'wgkdjKivQ10LUIuuJmINu0iabhDSyPIC1dNddmunPgo=': 888 } };
	evalAAFormula(0, "trigger.output[[asset!=base]].amount ", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
	})
});

test('trigger.output.asset with ambiguous asset', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777, 'wgkdjKivQ10LUIuuJmINu0iabhDSyPIC1dNddmunPgo=': 888 } };
	evalAAFormula(0, "trigger.output[[asset!=base]].asset ", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, "ambiguous");
	})
});

test('trigger concat asset', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, "trigger.output[[asset='s7GXNHSjRVIS6ohoDclYF/LbCnrR' || 'dBP429qLbBGWGMo=']].amount ", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 777);
	})
});

test('trigger formula', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, "trigger.address || ' ' || trigger.data.key1 || ' ' || (trigger.output[[asset='s7GXNHSjR'||'VIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=']].amount - trigger.output[[asset=base]].amount + 2)", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT val1 224");
	})
});

test('trigger formula with keywords', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", sqrt: {oracles: { key3: "val3", amount: 444 } }}, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, "trigger.address || ' ' || trigger.data.sqrt.oracles.amount || ' ' || (trigger.output[[asset='s7GXNHSjR'||'VIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=']].amount - trigger.output[[asset=base]] + 2)", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT 444 224");
	})
});

test('trigger formula with expr in data', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", ando: {oracles: { key3: "val3", amount: 444 } }}, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, " trigger.data.ando['ora'||'cles'].amount ", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 444);
	})
});

test('trigger with missing key', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", ando: {oracles: { key3: "val3", amount: 444 } }}, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, " trigger.data.ando['notora'||'cles'].amount || 1 || trigger.output[[asset='W/6iS75IT8mKJzKyyjz5dKCp9Ux6F7+AUUNq8VLiZ6o=']].amount || trigger.output[[asset='W/6iS75IT8mKJzKyyjz5dKCp9Ux6F7+AUUNq8VLiZ6o=']].asset", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 'false10none');
	})
});

test('trigger outputs', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", ando: {oracles: { key3: "val3", amount: 444 } }}, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, "trigger.outputs['s7GXNHSjRVIS6ohoD'||'clYF/LbCnrRdBP429qLbBGWGMo='] - trigger.outputs.base + trigger.outputs.nonexistent", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 222);
	})
});

test('trigger object converted to boolean', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", ando: {oracles: { key3: "val3", amount: 444 } }}, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, " trigger.data", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, true);
	})
});

test('trigger object returned as object', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", ando: {oracles: { key3: "val3", amount: 444 } }}, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalFormulaWithVars({ formula: " trigger.data.ando", trigger, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, {oracles: { key3: "val3", amount: 444 } });
	})
});

test('trigger object comparison', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", ando: {oracles: { key3: "val3", amount: 444 } }}, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, " trigger.data.ando == trigger.data.ando", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, true);
	})
});

test('trigger object converted to boolean and nonexistent', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", ando: {oracles: { key3: "val3", amount: 444 } }}, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, " trigger.data || (trigger.data.ando+2) || trigger.data.nonexistent.nonex || (trigger.data.ando.nonex-1)", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, "true3false-1");
	})
});

test('trigger.data with numeric index', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", arr: ['gg', 9] }, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, " trigger.data.arr[0]", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, "gg");
	})
});

test('$local_var with numeric index', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", arr: ['gg', 9] }, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, "$d = trigger.data; $d.arr.1", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 9);
	})
});

test('$_local_var', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", arr: ['gg', 9] }, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, "$_data = trigger.data; $_data.arr.1", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 9);
	})
});

test('$local_var with object under numeric index', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", arr: ['gg', {h: 88}, 4] }, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, "$d = trigger.data; $d.arr.1.h + trigger.data.arr.2", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 92);
	})
});

test('trigger with bad asset', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", ando: {oracles: { key3: "val3", amount: 444 } }}, outputs: { base: 555, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	evalAAFormula(0, "7 + trigger.output[[asset='bbbbb']].amount", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
	})
});

test.cb('attestation', t => {
	var db = require("../db");
	evalAAFormula(db, "attestation[[attestors=I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT, address=MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU]].email", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', (res, complexity) => {
		t.deepEqual(res, 'smith@matrix.com');
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('attestation int', t => {
	var db = require("../db");
	evalAAFormula(db, "attestation[[attestors=I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT, address=MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU]].age", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', (res, complexity, count_ops) => {
		t.deepEqual(res, 24);
		t.deepEqual(complexity, 2);
		t.deepEqual(count_ops, 2);
		t.end();
	})
});

test.cb('attestation int to string', t => {
	var db = require("../db");
	evalAAFormula(db, "attestation[[attestors=I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT, address=MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU, type='string']].age", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', (res, complexity) => {
		t.deepEqual(res, '24');
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('attestation calc field', t => {
	var db = require("../db");
	evalAAFormula(db, "attestation[[attestors=I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT, address=MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU]]['em'||'ail']", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 'smith@matrix.com');
		t.end();
	})
});

test.cb('attestation no field', t => {
	var db = require("../db");
	evalAAFormula(db, "attestation[[attestors=I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT, address=MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU, ifseveral='last', ifnone='vvv']]", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, true);
		t.end();
	})
});

test.cb('attestation ifnone with field', t => {
	var db = require("../db");
	evalAAFormula(db, "attestation[[attestors=I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT, address='MXMEKGN37H5QO2A'||'WHT7XRG6LHJVVTAWU', ifseveral='last', ifnone='v'||'vv']].somefield", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 'vvv');
		t.end();
	})
});

test.cb('attestation ifnone no field', t => {
	var db = require("../db");
	evalAAFormula(db, "attestation[[attestors=this_address, address=MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU, ifseveral='last', ifnone=333, type='string']]", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', (res, complexity) => {
		t.deepEqual(res, 333);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('attestation ifnone fractional no field', t => {
	var db = require("../db");
	evalAAFormula(db, "attestation[[attestors=this_address, address=MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU, ifseveral='last', ifnone=33.3, type='auto']]", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', (res, complexity) => {
		t.deepEqual(res, '33.3');
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('attestation ifseveral abort', t => {
	var db = require("../db");
	evalAAFormula(db, "attestation[[attestors=I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT, address=MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU, ifseveral='abort', ifnone='vvv']]", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
		t.end();
	})
});

test('true', t => {
	evalFormula(null, "true", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, true);
	});
});

test('ternary boolean 1', t => {
	evalFormula(null, '(2*2==5) ? "xx" : false', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, false);
	});
});

test('ternary boolean 2', t => {
	evalFormula(null, '(2*2==4) ? "xx" : true', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, "xx");
	});
});

test('concat boolean', t => {
	evalFormula(null, '"xx" || true', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, "xxtrue");
	});
});

test('multiply boolean', t => {
	evalFormula(null, '2 * true + 3 * false - true', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 1);
	});
});

test('min boolean', t => {
	evalFormula(null, 'min(2, true)', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 1);
	});
});

test('round boolean', t => {
	evalFormula(null, 'round(true)', [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 1);
	});
});


test.cb('balance 2 param', t => {
	var db = require("../db");
	evalAAFormula(db, "balance [MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU] [base]", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', (res, complexity, count_ops) => {
		t.deepEqual(res, 10000);
		t.deepEqual(complexity, 2);
		t.deepEqual(count_ops, 2);
		t.end();
	})
});

test.cb('balance 1 param', t => {
	var db = require("../db");
	evalAAFormula(db, "balance[base]", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', (res, complexity) => {
		t.deepEqual(res, 10000);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('balance with expr and trigger', t => {
	var db = require("../db");
	var trigger = { outputs: { base: 333, "s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=": 777 } };
	// trigger does not affect the balances in this test, we are not processing it and filling objValidationState.assocBalances
	evalAAFormula(db, "balance['ba'||'se']", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 10000);
		t.end();
	})
});

test.cb('balance with expr', t => {
	var db = require("../db");
	evalAAFormula(db, "balance[(2==1) ? 'bad address' : this_address]['ba'||'se']", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 10000);
		t.end();
	})
});

test.cb('balance with bad expr', t => {
	var db = require("../db");
	evalAAFormula(db, "balance[(2==2) ? 'bad address' : this_address]['ba'||'se'] + 1", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
		t.end();
	})
});

test.cb('balance with expr and concat', t => {
	var db = require("../db");
	evalAAFormula(db, "balance[this_address]['ba'||'se'] || ''", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, '10000');
		t.end();
	})
});

test.cb('balance with dot param', t => {
	var db = require("../db");
	evalAAFormula(db, "balance['ba'||'se'].aaa || ''", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
		t.end();
	})
});

test.cb('balance with asset not found', t => {
	var db = require("../db");
	evalAAFormula(db, "balance['s7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=']", {}, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', (res, complexity) => {
		t.deepEqual(res, 0);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test('read locals +', t => {
	evalFormulaWithVars({ formula: "$volume + $price", trigger: {}, locals: { volume: 100, price: false }, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops) => {
		t.deepEqual(res, 100);
		t.deepEqual(count_ops, 4);
	})
});

test('uninitialized locals', t => {
	evalFormulaWithVars({ formula: "$volume + $price", trigger: {}, locals: { volume: 100 }, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	//	t.deepEqual(count_ops, 4);
	})
});

test('read locals ||', t => {
	evalFormulaWithVars({ formula: "$volume || $price", trigger: {}, locals: { volume: 100, price: false }, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops) => {
		t.deepEqual(res, '100false');
		t.deepEqual(count_ops, 4);
	})
});

test('read locals with expr', t => {
	evalFormulaWithVars({ formula: "${'vo'||'lume'} || ${'non'||'existent'}", trigger: {}, locals: { volume: 100 }, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, '100false');
	})
});

test('read locals with expr evaluating to non-string', t => {
	evalFormulaWithVars({ formula: "${2*2} + 1", trigger: {}, locals: { volume: 100 }, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, null);
	})
});

test('read locals with expr with number', t => {
	evalFormulaWithVars({ formula: "${'a'||2*2} + ${'b'||5} + 1", trigger: {}, locals: { a4: 100 }, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 101);
		t.deepEqual(count_ops, 8);
	})
});

test('assign locals', t => {
	evalFormulaWithVars({ formula: "$volume = 55+1; $x=1; $a4 + $volume + $x", trigger: {}, locals: { a4: 100 }, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, 157);
	})
});

test('reassignment', t => {
	evalFormulaWithVars({ formula: "$volume = 55+1; $volume=6; $a4 + $volume", trigger: {}, locals: { a4: 100 }, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, null);
	})
});

test('reassignment after conditional', t => {
	evalFormulaWithVars({ formula: "if (false) $volume = 55; $volume=6; $volume", trigger: {}, locals: { a4: 100 }, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, null);
	})
});

test('assign with expr', t => {
	evalFormulaWithVars({ formula: "${'vo'||'lu'||(false ? 'gg' : 'me')} = 55+1; ${'x'}=1; $a4 + $volume + ${(1==2) ? 6 : 'x'}",trigger: {}, locals: {a4: 100}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, 157);
	})
});

test('if else', t => {
	evalFormulaWithVars({ formula: "if ($volume == 100) $price = 1; else $price = 2; $price", trigger: {}, locals: {volume: 100}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops) => {
		t.deepEqual(res, 1);
		t.deepEqual(count_ops, 7);
	})
});

test('if else block', t => {
	evalFormulaWithVars({ formula: "if ($volume == 100) {$price = 1;} else $price = 2; $x=10; $price * $x", trigger: {}, locals: {volume: 100}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, 10);
	})
});

test('if else with empty block', t => {
	evalFormulaWithVars({ formula: "if ($volume != 100) {} else $price = 1; $x=10; $price * $x", trigger: {}, locals: {volume: 100}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, 10);
	})
});

test('if true block', t => {
	evalFormulaWithVars({ formula: "if ($volume == 100) $price = 1; $x=10; $price * $x", trigger: {}, locals: {volume: 100}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, 10);
	})
});

test('if false block', t => {
	evalFormulaWithVars({ formula: "if ($volume < 100) $price = 1; $x=10; $price * $x", trigger: {}, locals: {volume: 100}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, 0);
	})
});

test('if else if else if else', t => {
	evalFormulaWithVars({ formula: "if (1) $price = 1; else if (2) $price=2; else if (3) $price=3; else $price=4; $price ", trigger: {}, locals: {volume: 100}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, 1);
	})
});

test('if else if else if else with triggers and math', t => {
	evalFormulaWithVars({ formula: "if ($volume < 100) $price = 1; else if ($volume > 100) $price=-1; else if ($z+trigger.data.a < 0) {$price=2;} else {$price=2; $y=3;} $x=10; $price * $x + $y + trigger.data.b", trigger: {}, locals: {volume: 100, z: false}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, 23);
	})
});

test('nested if else', t => {
	evalFormulaWithVars({ formula: "if (1) { $a=2; if(0)$price = 1; else $price=-1; $x=10;} else if (2) $price=2; else $price=4; $price * $x * $a", trigger: {}, locals: {volume: 100}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		t.deepEqual(res, -20);
	})
});

test.cb('state var', t => {
	evalFormulaWithVars({ formula: "var['points']", trigger: {}, locals: {volume: 100}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, '1.2345');
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('state var with address and with math', t => {
	evalFormulaWithVars({ formula: "$name='points'; var[$name] - 2 * var[this_address]['poi'||'nts'] + var[I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT]['temperature'] + var['nonexistent']", trigger: {}, locals: {volume: 100}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, (-1.2345 + 18.5).toString());
		t.deepEqual(complexity, 5);
		t.end();
	})
});

test.cb('local var assignment with bStatementsOnly', t => {
	var locals = {};
	evalFormulaWithVars({ formula: "$x = 'kk'; $y = 9;", trigger: {}, locals: locals, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', bStatementsOnly: true }, (res, complexity) => {
		t.deepEqual(res, true);
		t.deepEqual(locals.x, 'kk');
		t.deepEqual(complexity, 1);
		t.end();
	})
});

test.cb('local var assignment without bStatementsOnly', t => {
	var locals = {};
	evalFormulaWithVars({ formula: "$x = 'kk'; $y = 9;", trigger: {}, locals: locals, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU',  }, (res, complexity) => {
		t.deepEqual(res, null);
		t.end();
	})
});

test('calculated local var name', t => {
	var locals = {};
	evalFormulaWithVars({ formula: "${'x'||''} = 'kk'; $x", trigger: {}, locals: locals, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU',  }, (res, complexity) => {
		t.deepEqual(res, 'kk');
	})
});

test('empty local var name', t => {
	var locals = {};
	evalFormulaWithVars({ formula: "${''} = 'kk'; 5", trigger: {}, locals: locals, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU',  }, (res, complexity) => {
		t.deepEqual(res, null);
	})
});

test.cb('state var assignment with bStateVarAssignmentAllowed and bStatementsOnly', t => {
	var stateVars = {};
	evalFormulaWithVars({ formula: "var ['x'] = 'kk';", trigger: {}, locals: {volume: 100}, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', bStateVarAssignmentAllowed: true, bStatementsOnly: true }, (res, complexity) => {
		t.deepEqual(res, true);
		t.deepEqual(stateVars.MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU.x.value, 'kk');
		t.deepEqual(stateVars.MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU.x.updated, true);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('state var assignment without bStateVarAssignmentAllowed and with bStatementsOnly', t => {
	var stateVars = {};
	evalFormulaWithVars({ formula: "var['x'] = 'kk';", trigger: {}, locals: {volume: 100}, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', bStateVarAssignmentAllowed: false, bStatementsOnly: true }, res => {
		t.deepEqual(res, null);
		t.end();
	})
});

test.cb('state var assignment with bStateVarAssignmentAllowed and without bStatementsOnly', t => {
	var stateVars = {};
	evalFormulaWithVars({ formula: "var['x'] = 'kk';", trigger: {}, locals: {volume: 100}, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', bStateVarAssignmentAllowed: true, bStatementsOnly: false }, res => {
		t.deepEqual(res, null);
		t.end();
	})
});

function assignBalanceToStateVar(t, expected_value, restoreFixMci) {
	var address = 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU';
	var stateVars = {};
	var vstate = _.clone(objValidationState);
	vstate.assocBalances = { [address]: { base: 9999999999999998 } };
	evalFormulaWithVars({ formula: "var['x'] = balance[base];", trigger: {}, locals: {}, stateVars, objValidationState: vstate, address, bStateVarAssignmentAllowed: true, bStatementsOnly: true }, res => {
		if (restoreFixMci !== undefined)
			constants.pemCurvesFixMci = restoreFixMci;
		t.deepEqual(res, true);
		t.deepEqual(stateVars[address].x.value.toNumber(), expected_value);
		t.end();
	});
}

// the stored value must be the same as what is read back later, otherwise storage_size drifts
test.cb.serial('state var assignment of unrounded balance is rounded after pemCurvesFixMci', t => {
	assignBalanceToStateVar(t, 1e16);
});

test.cb.serial('state var assignment of unrounded balance is not rounded before pemCurvesFixMci', t => {
	constants.pemCurvesFixMci = 100000;
	assignBalanceToStateVar(t, 9999999999999998, 0);
});


test.cb('state var assignment with locals and math', t => {
	var stateVars = {MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: {a: {value: new Decimal(10)}}};
	evalFormulaWithVars({ formula: "$b=2*var['a']; var['x'] = 'kk'||var['a']||$b; var['x']='+'||var['x']||var['player_name']||var[I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT]['temperature'];", trigger: {}, locals: {volume: 100}, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', bStateVarAssignmentAllowed: true, bStatementsOnly: true }, (res, complexity) => {
		t.deepEqual(res, true);
		t.deepEqual(stateVars.MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU.x.value, '+kk1020John18.5');
		t.deepEqual(stateVars.MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU.x.updated, true);
		t.deepEqual(complexity, 8);
		t.end();
	})
});

test('sha256', t => {
	var str = 'abcd';
	var hash = crypto.createHash("sha256").update(str, "utf8").digest("base64");
	evalFormulaWithVars({ formula: "sha256('ab'||'cd')", trigger: {}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, hash);
		t.deepEqual(complexity, 2);
	})
});

test('sha256 of object', t => {
//	var str = 'true';
	var trigger = { data: { a: 5 } };
	var hash = objectHash.getBase64Hash(trigger.data, true);
	evalFormulaWithVars({ formula: "sha256 (trigger.data)", trigger, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, hash);
		t.deepEqual(complexity, 2);
	})
});

test('sha256 with false', t => {
	var str = 'false';
	var hash = crypto.createHash("sha256").update(str, "utf8").digest("base64");
	evalFormulaWithVars({ formula: "sha256(trigger.data.nonex)", trigger: { data: {a: 5}}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, hash);
		t.deepEqual(complexity, 2);
	})
});

test('sha256 with numbers', t => {
	var str = '2';
	var hash = crypto.createHash("sha256").update(str, "utf8").digest("base64");
	evalFormulaWithVars({ formula: "sha256(1+1)", trigger: {}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, hash);
		t.deepEqual(complexity, 2);
	})
});

test('sha256 hex', t => {
	var str = 'abcd';
	var hash = crypto.createHash("sha256").update(str, "utf8").digest("hex");
	evalFormulaWithVars({ formula: "sha256(trigger.data.str, 'hex')", trigger: {data: {str: str}}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, hash);
		t.deepEqual(complexity, 2);
	})
});

test('sha256 hex expr', t => {
	var str = 'abcd';
	var hash = crypto.createHash("sha256").update(str, "utf8").digest("hex");
	evalFormulaWithVars({ formula: "sha256(trigger.data.str, 'he'||'x')", trigger: {data: {str: str}}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, hash);
		t.deepEqual(complexity, 2);
	})
});

test('sha256 base32 expr', t => {
	var base32 = require('thirty-two');
	var str = 'abcd';
	var hash = base32.encode(crypto.createHash("sha256").update(str, "utf8").digest()).toString();
	evalFormulaWithVars({ formula: "sha256(trigger.data.str, 'base32')", trigger: {data: {str: str}}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, hash);
		t.deepEqual(complexity, 2);
	})
});

test('sha256 bad format', t => {
	var str = 'abcd';
	var hash = crypto.createHash("sha256").update(str, "utf8").digest("hex");
	evalFormulaWithVars({ formula: "sha256(trigger.data.str, 'invalid')", trigger: {data: {str: str}}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, null);
	})
});

test('chash of object', t => {
	var trigger = { data: { a: 5 } };
	var hash = objectHash.getChash160(trigger.data);
	evalFormulaWithVars({ formula: "chash160 (trigger.data)", trigger, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, hash);
		t.deepEqual(complexity, 2);
	})
});

test('chash of number', t => {
	var trigger = { data: { a: 5 } };
	var hash = chash.getChash160(trigger.data.a+'');
	evalFormulaWithVars({ formula: "chash160 (trigger.data.a)", trigger, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, hash);
		t.deepEqual(complexity, 2);
	})
});
	
test.cb('signature verification', t => {
	var db = require("../db");
	var mnemonic = new Mnemonic();
	var xPrivKey = mnemonic.toHDPrivateKey().derive("m/44'/0'/0'/0/0");
	var pubkey = xPrivKey.publicKey.toBuffer().toString("base64");
	var definition = ["sig", {"pubkey": pubkey}];
	var address = objectHash.getChash160(definition);

	var trigger = {
		data: {
			signed_package: {
				signed_message: {
					order: 11,
					pair: "GB/USD",
					amount: 1.23,
					price: 42.3
				},
				version: '2.0',
				last_ball_unit: 'oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0=',
				authors: [{
					address: address,
					definition: definition,
					authentifiers: {'r': '-------------'}
				}]
			}
		}
	};
	var hash = objectHash.getSignedPackageHashToSign(trigger.data.signed_package);
	var signature = ecdsaSig.sign(hash, xPrivKey.privateKey.bn.toBuffer({ size: 32 }));
	trigger.data.signed_package.authors[0].authentifiers.r = signature;
//	trigger.data.signed_package.signed_message.order = 12;
	evalFormulaWithVars({ conn: db, formula: "is_valid_signed_package(trigger.data.signed_package, '"+address+"')", trigger: trigger, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test('otherwise true with trigger', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } } };
	evalAAFormula(0, "trigger.data.key1 otherwise 66", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, "val1");
	})
});

test('otherwise false with trigger', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } } };
	evalAAFormula(0, "trigger.data.key1111 otherwise 66", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 66);
	})
});

test('triple otherwise with trigger', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } } };
	evalAAFormula(0, "trigger.data.key1111 otherwise trigger.data.xxxx otherwise trigger.data.key1 otherwise 66", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, "val1");
	})
});

test('triple otherwise with ternary and trigger', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } } };
	evalAAFormula(0, "trigger.data.key2 ? 0 : 'ss' otherwise trigger.data.xxxx otherwise trigger.data.key1 otherwise 66", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, "val1");
	})
});

test('otherwise false with invalid alternative', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } } };
	evalAAFormula(0, "trigger.data.key111 otherwise 1/0", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
	})
});

test('response', t => {
	var responseVars = {};
	evalFormulaWithVars({ formula: "response['zzz'] = 99;", trigger: {}, locals: { a4: 100 }, responseVars: responseVars, objValidationState: objValidationState, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, true);
		t.deepEqual(responseVars.zzz, 99);
	})
});

test('reading response', t => {
	var responseVars = {};
	evalFormulaWithVars({ formula: "$a = response['zzz'];", trigger: {}, locals: { a4: 100 }, responseVars: responseVars, objValidationState: objValidationState, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, null);
	})
});

test('formula in response', t => {
	var responseVars = {};
	evalFormulaWithVars({ formula: "response ['zz'||'z'] = 99; 2*2", trigger: {}, locals: { a4: 100 }, responseVars: responseVars, objValidationState: objValidationState, bStatementsOnly: false, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, 4);
		t.deepEqual(responseVars.zzz, 99);
	})
});

test('large number in response', t => {
	var responseVars = {};
	evalFormulaWithVars({ formula: "response['z'] = 5e308;", trigger: {}, locals: { a4: 100 }, responseVars: responseVars, objValidationState: objValidationState, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, null);
	})
});

test.cb('response unit', t => {
	var stateVars = {};
	evalFormulaWithVars({ formula: "var['unit'] = response_unit;", trigger: {}, locals: { a4: 100 }, stateVars: stateVars, objValidationState: objValidationState, bStatementsOnly: true, bStateVarAssignmentAllowed: true, objResponseUnit: {unit: 'theunit'}, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, true);
		t.deepEqual(stateVars.MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU.unit.value, 'theunit');
		t.end();
	})
});

test('misplaced response unit', t => {
	var stateVars = {};
	evalFormulaWithVars({ formula: "var['unit'] = response_unit;", trigger: {}, locals: { a4: 100 }, stateVars: stateVars, objValidationState: objValidationState, bStatementsOnly: true,  robjResponseUnit: {unit: 'theunit'}, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, null);
	})
});

test('double !! false', t => {
	var stateVars = {};
	evalFormulaWithVars({ formula: "!!trigger.data.xxx", trigger: {}, locals: { a4: 100 }, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, false);
	})
});

test('double !! true', t => {
	var stateVars = {};
	evalFormulaWithVars({ formula: "!!trigger.data.xxx", trigger: { data: { xxx: 55 } }, locals: { a4: 100 }, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, true);
	})
});

test('double !! false 0', t => {
	var stateVars = {};
	evalFormulaWithVars({ formula: "!!trigger.data.xxx", trigger: { data: { xxx: 0 } }, locals: { a4: 100 }, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, false);
	})
});

test('double !! false empty string', t => {
	var stateVars = {};
	evalFormulaWithVars({ formula: "!!trigger.data.xxx", trigger: { data: { xxx: '' } }, locals: { a4: 100 }, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, false);
	})
});

test('AND is interrupted after first false', t => {
	var stateVars = {};
	evalFormulaWithVars({ formula: "trigger.data.xxx AND var[trigger.data.xxx]", trigger: { data: { a: '' } }, locals: { a4: 100 }, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, false);
	})
});

test('OR is interrupted after first true', t => {
	var stateVars = {};
	evalFormulaWithVars({ formula: "trigger.data.a OR var[trigger.data.xxx]", trigger: { data: { a: 'aaa' } }, locals: { a4: 100 }, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, true);
	})
});

test('bounce expr', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "bounce('error message')", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
	})
});

test('bounce expr false', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "(1==2) ? bounce('error message') : 8", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 8);
	})
});

test('bounce statement true', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "if (1==1) bounce('error message'); 7", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
	})
});

test('bounce statement false', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "if (1==2) bounce('error message');\n7", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 7);
	})
});

test('require met', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "require(trigger.data.key1 == 'val1', 'error '||'message'); 7", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 7);
	})
});

test('required condition not met', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "require(trigger.data.key11, 'no '||'key11'); 7", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
	})
});

test('required condition not met with 0', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: 0, key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "require(trigger.data.key1, 'no key1'); 7", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
	})
});

test('required condition not met with calc and 0', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: 10, key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "require(trigger.data.key1 - 10, 'no key1'); 7", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
	})
});

test('log', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: 10, key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "log(trigger.data.key1, 'msg', trigger.data.key2); log('address', trigger.address); bounce('bounced')", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
	})
});

test('return expr', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "if (1==1) return 'aaa'; 3", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 'aaa');
	})
});

test('return expr false', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "if (1==2) return 'aaa'; 3", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, 3);
	})
});

test('return false', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "if (1==1) return false; $a=is_valid_signed_package('invalid', 'invalid'); 3", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, false);
	})
});

test('empty return', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalAAFormula(0, "if (1==2) return; 3", trigger, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', res => {
		t.deepEqual(res, null);
	})
});

test('empty return with statements', t => {
	evalFormulaWithVars({ formula: "if (1==1) return; $a=9;", trigger: {}, locals: { a4: 100 }, stateVars: {}, objValidationState: objValidationState, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, true);
	})
});

test('non-empty return with statements', t => {
	evalFormulaWithVars({ formula: "if (1==2) return 'aa'; $a=9;", trigger: {}, locals: { a4: 100 }, stateVars: {}, objValidationState: objValidationState, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, null);
	})
});

test('local vars with selectors', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalFormulaWithVars({ formula: "$a=trigger.data.key2; $b=trigger.data.key1; $a.key4||$a||$a.xxx||$b.xxx", trigger: trigger, locals: { a4: 100 }, stateVars: {}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, "444truefalsefalse");
	})
});

test('assignment to uninitialized local var with selector', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalFormulaWithVars({ formula: "$a.x=1; true", trigger: trigger, locals: { a4: 100 }, stateVars: {}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, null);
	})
});

test('local vars with selectors by expr', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalFormulaWithVars({ formula: "$a=trigger.data.key2; $a['key'||'4']", trigger: trigger, locals: { a4: 100 }, stateVars: {}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, 444);
	})
});

test('selectors on a scalar var', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalFormulaWithVars({ formula: "$a=8; $a.x=9; $a", trigger: trigger, locals: { a4: 100 }, stateVars: {}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, null);
	})
});

test('line comment', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalFormulaWithVars({ formula: "$a=11; // a comment\n$a-1", trigger: trigger, locals: { a4: 100 }, stateVars: {}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, 10);
	})
});

test('comment', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalFormulaWithVars({ formula: "$a=11; /* a\n comment */ $a-1", trigger: trigger, locals: { a4: 100 }, stateVars: {}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, 10);
	})
});

test('comment within string', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalFormulaWithVars({ formula: "$a='xx /* a\n comment */ yyy'; $a", trigger: trigger, locals: { a4: 100 }, stateVars: {}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, 'xx /* a\n comment */ yyy');
	})
});

test('line comment within string', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	evalFormulaWithVars({ formula: "$a='xx // a\n comment yyy'; $a", trigger: trigger, locals: { a4: 100 }, stateVars: {}, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, res => {
		t.deepEqual(res, 'xx // a\n comment yyy');
	})
});

test.cb('var += assignment', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { x: { value: new Decimal(8) } } };
	evalFormulaWithVars({ formula: "var['x'] += 1+2; var['y'] ||= '2';", trigger: trigger, locals: { a4: 100 }, stateVars: stateVars, bStatementsOnly: true, bStateVarAssignmentAllowed: true, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 3);
		t.deepEqual(stateVars.MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU.x.value.toNumber(), 11);
		t.deepEqual(stateVars.MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU.y.value, 'false2');
		t.end();
	})
});

test('local var += assignment', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	var stateVars = {  };
	evalFormulaWithVars({ formula: "$x += 3;", trigger: trigger, locals: { a4: 100 }, stateVars: stateVars, bStatementsOnly: true, bStateVarAssignmentAllowed: true, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, null);
	})
});

test('var += string assignment', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { x: { value: new Decimal(8) } } };
	evalFormulaWithVars({ formula: "var['x'] += '2';", trigger: trigger, locals: { a4: 100 }, stateVars: stateVars, bStatementsOnly: true, bStateVarAssignmentAllowed: true, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, null);
	})
});

test('long var assignment', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { x: { value: new Decimal(8) } } };
	evalFormulaWithVars({ formula: "var['x'] = '"+'a'.repeat(1025)+"';", trigger: trigger, locals: { a4: 100 }, stateVars: stateVars, bStatementsOnly: true, bStateVarAssignmentAllowed: true, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, null);
	})
});

test('long var name assignment', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { key1: "val1", key2: { key3: "val3", key4: 444 } }, outputs: { base: 555 } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { x: { value: new Decimal(8) } } };
	evalFormulaWithVars({ formula: "var['"+'a'.repeat(129)+"'] = 'c';", trigger: trigger, locals: { a4: 100 }, stateVars: stateVars, bStatementsOnly: true, bStateVarAssignmentAllowed: true, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, null);
	})
});

test('asset base', t => {
	var trigger = {  };
	var stateVars = {  };
	evalFormulaWithVars({ formula: "asset['base'].cap - 1", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 1e15 - 1);
	})
});

test('asset base with formula', t => {
	var trigger = {  };
	var stateVars = {  };
	evalFormulaWithVars({ formula: "asset['ba'||'se']['is_'||'transferrable']", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, true);
	})
});

test.cb('asset non-base cap', t => {
	var db = require("../db");
	var trigger = {  };
	var stateVars = {  };
	evalFormulaWithVars({ conn: db, formula: "asset['oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0='].cap - 2", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 6000 - 2);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('asset non-base is_issued false', t => {
	var db = require("../db");
	var trigger = {  };
	var stateVars = {  };
	evalFormulaWithVars({ conn: db, formula: "asset['oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0='].is_issued", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('asset non-base is_issued true', t => {
	var db = require("../db");
	var trigger = {  };
	var stateVars = {  };
	evalFormulaWithVars({ conn: db, formula: "asset['DTDDiGV4wBlVUdEpwwQMxZK2ZsHQGBQ6x4vM463/uy8='].is_issued", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('asset non-base auto_destroy', t => {
	var db = require("../db");
	var trigger = {  };
	var stateVars = {  };
	evalFormulaWithVars({ conn: db, formula: "asset['DTDDiGV4wBlVUdEpwwQMxZK2ZsHQGBQ6x4vM463/uy8=']['auto_destroy']", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('asset non-existing', t => {
	var db = require("../db");
	var trigger = {  };
	var stateVars = {  };
	evalFormulaWithVars({ conn: db, formula: "asset['xx'||''].exists", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('asset exists', t => {
	var db = require("../db");
	var trigger = {  };
	var stateVars = {  };
	evalFormulaWithVars({ conn: db, formula: "asset['oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0='].exists", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('asset definer_address', t => {
	var db = require("../db");
	var trigger = {  };
	var stateVars = {  };
	evalFormulaWithVars({ conn: db, formula: "asset['oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0='].definer_address", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 'BVVJ2K7ENPZZ3VYZFWQWK7ISPCATFIW3');
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test('mci', t => {
	var trigger = {  };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: "mci + 1", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 1001);
		t.deepEqual(complexity, 1);
	})
});

test('timestamp', t => {
	var trigger = {  };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: "timestamp + 1", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 1.5e9+1);
		t.deepEqual(complexity, 1);
	})
});

test('json_stringify', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: "json_stringify(trigger.data)", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, '{"ww":{"aa":8,"dd":"h"},"z":["z",9,"ak"]}');
		t.deepEqual(complexity, 1);
	})
});

test('json_stringify number', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: "json_stringify(trigger.data.ww.aa)", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, '8');
		t.deepEqual(complexity, 1);
	})
});

test('json_stringify large number', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: "json_stringify(5e308)", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, null);
	})
});

test('json_stringify empty object', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: "json_stringify({a:[{}, {b:[]}, {c: 6}]})", trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, '{"a":[{},{"b":[]},{"c":6}]}');
		t.deepEqual(complexity, 1);
	})
});

test('json_parse', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: `json_parse('{"ww":{"aa":8,"dd":"h"},"z":["z",9,"ak"]}')`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}});
		t.deepEqual(complexity, 2);
	})
});

test('json_parse invalid json', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: `json_parse('{"ww":{"aa":8,"dd":"h"},"z":["z",9,"ak"]')`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 2);
	})
});

test('json_parse not a string', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: `json_parse(8)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 8);
	})
});

test('json_parse object with object result', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: `json_parse(trigger.data.ww)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, true);
	})
});

test('json_parse object with scalar result', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: `json_parse(trigger.data.ww)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, bObjectResultAllowed: false, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, true);
	})
});

test('json_parse scalar with object result', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: `json_parse(trigger.data.ww.aa)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 8);
	})
});

test('json_parse scalar with scalar result', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: `json_parse(trigger.data.ww.aa)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, bObjectResultAllowed: false, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 8);
	})
});

test('json_parse null', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: `$x = json_parse("null"); length($x)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, bObjectResultAllowed: false, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 5); // length of string "false" (null is converted to false)
	})
});

test('json_parse "key":null', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: `$x = json_parse('{"key":null}'); length($x.key)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, bObjectResultAllowed: false, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 5); // length of string "false" (null is converted to false)
	})
});

test('json_parse [null]', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: `$x = json_parse('[null]'); length($x[0])`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, bObjectResultAllowed: false, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 5); // length of string "false" (null is converted to false)
	})
});

test('constructor on decimal', t => {
	var trigger = { data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}} };
	var stateVars = {  };
	evalFormulaWithVars({
		conn: null, formula: `
			$x = 5;
			$y = $x.constructor;
			$ob = {a:$x};
			$z = $ob.a.constructor;
			$ar = [5];
			$w = $ar[0].constructor;
			$q = $ar.constructor; // unwrapOneElementArrays
		//	$ob.a.constructor.v = 6;
			[$y, $z, $w, $q]
		`, trigger: trigger, locals: {}, stateVars: stateVars, objValidationState: objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'
	}, (res, complexity) => {
		t.deepEqual(res, [false, false, false, false]);
	})
});

test('this_address', t => {
	var trigger = {  };
	var stateVars = {  };
	evalFormulaWithVars({ conn: null, formula: `this_address || '@'`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU@');
	})
});

test('very long string', t => {
	var trigger = {  };
	var stateVars = {};
	var str = 'a'.repeat(1000);
	evalFormulaWithVars({ conn: null, formula: `$x="${str}"; $y=$x||$x; $z=$y||$y; $w=$z||$z; $w`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, null);
	})
});

test('trigger.initial_address', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", initial_address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `trigger.address == trigger.initial_address`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, true);
	})
});

test('underflow', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", initial_address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `2e-324`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 0);
	})
});

test('mod', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `11+8%3`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity) => {
		t.deepEqual(res, 13);
	})
});

test('fractional mod', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `1%0.9`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, '0.1');
		t.deepEqual(count_ops, 2);
	})
});

test('fractional negative mod', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `1%(-0.9)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, '0.1');
		t.deepEqual(count_ops, 3);
	})
});

test.cb('mod assignment', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: {x: { value: new Decimal(47) } } };
	evalFormulaWithVars({ conn: null, formula: `var['x'] %= 3;`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', bStatementsOnly: true, bStateVarAssignmentAllowed: true}, (res, complexity) => {
		t.deepEqual(res, true);
		t.deepEqual(stateVars.MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU.x.value.toNumber(), 2);
		t.end();
	})
});

test('mc_unit', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `(1==2) ? 6 : mc_unit`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0=');
		t.deepEqual(count_ops, 4);
	})
});

test('number_from_seed', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `number_from_seed("vvv")`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, '0.240886496464544');
		t.deepEqual(count_ops, 2);
	})
});

test('int number_from_seed', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `number_from_seed("vvv", 99)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 24);
		t.deepEqual(count_ops, 2);
	})
});

test('int number_from_seed with min', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `number_from_seed("vvv", 10, 109)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 34);
		t.deepEqual(count_ops, 2);
	})
});

test('number_from_seed too many params', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `number_from_seed("vvv", 10, 99, 77)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});


test('number_from_seed with non-int min', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT" };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `number_from_seed("vvv", '10', 109)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('typeof', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `typeof("vvv") || typeof(trigger.data) || typeof(2*2) || typeof(2==3)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'stringobjectnumberboolean');
	})
});

test('length', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `length("vvv") || length(trigger.data) || length(20*20) || length(2==3)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, '3235');
	})
});

test('is_valid_address', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `is_valid_address("MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU") || is_valid_address(trigger.data.z) || is_valid_address(20*20) || is_valid_address(2==3)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'truefalsefalsefalse');
		t.deepEqual(complexity, 5);
	})
});

test('is_valid_address bad string literal', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `is_valid_address("bbb")`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, false);
	})
});

test('is_valid_address bad type', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `is_valid_address(88)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, false);
	})
});

test('starts_with ends_with contains', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `starts_with("abcd", "abc") || starts_with('abcd', 'cd') || ends_with('abcd', 'cd') || ends_with("abcd", "abc") || contains('abcd', 'bc') || contains('abcd', 'x')`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'truefalsetruefalsetruefalse');
		t.deepEqual(complexity, 1);
	})
});

test('has_only', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `has_only("abcd", "\\w") || ' ' || has_only("a\\ec9]d", "\\w]\\\\\\\\-") || ' ' || has_only("abssc#d", "\\w.")`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'true true false');
		t.deepEqual(complexity, 4);
	})
});

test('has_only invalid escaped ]', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `has_only("abcd", "\\w\\]")`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 2);
	})
});

test('has_only invalid final \\', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `has_only("abcd", "a-z\\\\")`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 2);
	})
});

test('index_of', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `index_of("abcd", "cd") || index_of('abcd', 'z')`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, '2-1');
		t.deepEqual(complexity, 1);
	})
});

test('substring', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `substring("abcd", 1) || ' ' || substring('abcd', -2) || ' ' || substring('abcd', 1, 2) || ' ' || substring("abcd", 1, 100) || ' ' || substring('abcd', -2, 100)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'bcd cd bc bcd cd');
		t.deepEqual(complexity, 1);
	})
});

test('substring with string index', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `substring("abcd", 'd'||'')`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 1);
	})
});

test('replace', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: 'xx', ww: '.'}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `replace("abxxcdxx", trigger.data.z, trigger.data.ww)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, "ab.cd.");
		t.deepEqual(complexity, 1);
	})
});

test('replace number', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: 8, ww: 5}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `replace("8ab8cd8", trigger.data.z, trigger.data.ww)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, "5ab5cd5");
		t.deepEqual(complexity, 1);
	})
});

test('replace to object', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: 'xx', ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `replace("abxxcdxx", trigger.data.z, trigger.data.ww)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, "abtruecdtrue");
		t.deepEqual(complexity, 1);
	})
});

test('replace none', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: 'xx', ww: 'w'}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `replace("abxcdx", trigger.data.z, trigger.data.ww)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, "abxcdx");
		t.deepEqual(complexity, 1);
	})
});

test('timestamp_to_string', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `timestamp_to_string(timestamp)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, '2017-07-14T02:40:00Z');
		t.deepEqual(complexity, 1);
	})
});

test('timestamp_to_string date and time', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `timestamp_to_string(timestamp, 'date') || ' at ' || timestamp_to_string(timestamp, 'time')`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, '2017-07-14 at 02:40:00');
		t.deepEqual(complexity, 1);
	})
});

test('timestamp_to_string invalid', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `timestamp_to_string(timestamp, 'cc')`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('timestamp_to_string with too big timestamp', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `timestamp_to_string(8640000000001)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('parse_date', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `parse_date('1970-01-01') || ' ' || parse_date('2017-07-14T02:40:00Z') || ' ' || parse_date('2017-07-14T02:41:00')`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, '0 1500000000 1500000060');
		t.deepEqual(complexity, 1);
	})
});

test('parse_date invalid', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `parse_date('1970-01-32') || ' ' || parse_date('bb') || ' ' || parse_date(8)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'false false false');
		t.deepEqual(complexity, 1);
	})
});

test('storage_size', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `storage_size + 10`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 210);
		t.deepEqual(complexity, 1);
	})
});

test.cb('is_aa', t => {
	var db = require("../db");
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: db, formula: `is_aa(this_address) || is_aa('MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU') || is_aa(2*2) || is_aa('JPQKPRI5FMTQRJF4ZZMYZYDQVRD55OTC')`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'truetruefalsefalse');
		t.deepEqual(complexity, 5);
		t.end();
	})
});

test.cb('is_aa invalid literal', t => {
	var db = require("../db");
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: 8}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: db, formula: `is_aa(6)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, false);
		t.end();
	})
});

test('is_integer', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: '8', bb: '-7'}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `is_integer(trigger.data.z.1) || is_integer(trigger.data.ww.aa) || is_integer(trigger.data.ww.bb) || is_integer(trigger.data.z) || is_integer(trigger.data.ww.dd)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'truetruetruefalsefalse');
		t.deepEqual(complexity, 1);
	})
});

test('is_integer invalid', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: '8', bb: '-7'}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `is_integer('nn')`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, false);
	})
});

test('is_valid_amount', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { z: ['z', 9, 'ak'], ww: {dd: 'h', aa: '8', bb: '-7', cc: 9.9e15}}  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `is_valid_amount(trigger.data.z.1) || is_valid_amount(trigger.data.ww.aa) || is_valid_amount(trigger.data.ww.bb) || is_valid_amount(trigger.data.z) || is_valid_amount(trigger.data.ww.dd) || is_valid_amount(trigger.data.ww.cc)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'truetruefalsefalsefalsefalse');
		t.deepEqual(complexity, 1);
	})
});

test('selector with search criteria', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=trigger.data; $x.messages[[.app = 'payment', .payload.asset != 'ff', .payload.outputs.0.amount > 10]].payload.asset`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'sss');
		t.deepEqual(complexity, 1);
	})
});

test('selector with search criteria comparing objects', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { list: [{id: 1, o: {x: 1, y: [2, 3]}}, {id: 2, o: {x: 1, y: [2, 4]}}, {id: 3, o: 5}], target: {x: 1, y: [2, 4]} }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=trigger.data; $x.list[[.o = $x.target]].id`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 2);
	});
	evalFormulaWithVars({ conn: null, formula: `$x=trigger.data; $x.list[[.o != {x: 1, y: [2, 3]}, .id < 3]].id`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 2);
	});
	evalFormulaWithVars({ conn: null, formula: `$x=trigger.data; $x.list[[.o > $x.target]].id`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	});
});

test('selector with search criteria and 2 payments', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {asset: 'asset2', outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=trigger.data; $x.messages[[.app = 'payment', .payload.asset = 'sss', .payload.outputs.0.amount > 10]].payload.outputs.address`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'ADDR');
		t.deepEqual(complexity, 1);
	})
});

test('2 selectors with search criteria and 2 payments', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {asset: 'asset2', outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=trigger.data; $x.messages[[.app = 'payment', .payload.asset = 'sss', .payload.outputs.0.amount > 10]].payload.outputs[[.address!=9]].address`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'ADDR');
		t.deepEqual(complexity, 1);
	})
});

test('selector with search criteria and none', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=trigger.data; $x.messages[[.app = 'payment', .payload.asset = none, .payload.outputs.0.amount > 10]].payload.outputs.amount`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 5000);
		t.deepEqual(complexity, 1);
	})
});

test('selector with search criteria and !=none', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=trigger.data; $x.messages[[.app = 'payment', .payload.asset != none, .payload.outputs.0.amount > 10]].payload.outputs.amount`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 1000);
		t.deepEqual(complexity, 1);
	})
});

test('selector with search criteria and deep none', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=trigger.data; $x.messages[[ .payload.asset = none, .payload.outputs.0.amount = none]].payload.age`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 88);
		t.deepEqual(complexity, 1);
	})
});

test('selector with search criteria and deep !=none', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `trigger.data.messages[[ .payload.asset = none, .payload.outputs.0.amount != none]].payload.outputs.amount`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 5000);
		t.deepEqual(complexity, 1);
	})
});

test('selector with search criteria and 2-element array after filtering', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=trigger.data; $x.messages[[ .app = 'payment', .payload.outputs.0.amount != none]].payload.outputs.amount`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 1);
	})
});

test('is_array', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `is_array(trigger.data.messages) || is_array(trigger.data.messages.0) || is_array(trigger.data.messages.0.app) || is_array(trigger.data.nonexistent)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'truefalsefalsefalse');
		t.deepEqual(complexity, 1);
	})
});

test('is_assoc', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `is_assoc(trigger.data.messages) || is_assoc(trigger.data.messages.0) || is_assoc(trigger.data.messages.0.app) || is_assoc(trigger.data.nonexistent)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'falsetruefalsefalse');
		t.deepEqual(complexity, 1);
	})
});

test('array_length', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `array_length(trigger.data.messages)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 3);
		t.deepEqual(complexity, 1);
	})
});

test('array_length invalid obj', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `array_length(trigger.data)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 1);
	})
});

test('array_length invalid scalar', t => {
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `array_length(trigger.data.messages[0].app)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 1);
	})
});

test.cb('unit', t => {
	var db = require("../db");
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: db, formula: `unit['oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0='].authors[0].address`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'TU3Q44S6H2WXTGQO6BZAGWFKKJCF7Q3W');
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('unit timestamp', t => {
	var db = require("../db");
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: db, formula: `unit['oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0='].timestamp`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 0);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('unit and var', t => {
	var db = require("../db");
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: db, formula: `$u = unit['oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0=']; $u.authors[0].address`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'TU3Q44S6H2WXTGQO6BZAGWFKKJCF7Q3W');
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('unit selector and var', t => {
	var db = require("../db");
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: db, formula: `$u = unit['oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0='].authors; $u[0].address`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'TU3Q44S6H2WXTGQO6BZAGWFKKJCF7Q3W');
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('unit with null field', t => {
	const db = require("../db");
	const kvstore = require("../kvstore");
	let fakeUnit = {
		version: '4.0dev',
		alt: '2',
		messages: [{
			app: 'payment',
			payload_location: 'inline',
			payload_hash: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
			payload: {
				outputs: [{ address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', amount: 1000 }],
				inputs: [{ unit: constants.GENESIS_UNIT, message_index: 0, output_index: 0 }]
			}
		}],
		authors: [{ address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }],
		parent_units: [constants.GENESIS_UNIT],
		last_ball_unit: constants.GENESIS_UNIT,
		last_ball: 'oiIA6Y/BBKMiRiQNBJijpADBVnCKJN6oG7Z2OcbRnMA=',
		headers_commission: 100,
		payload_commission: 100,
		timestamp: 1700000000
	};
	const unit = objectHash.getUnitHash(fakeUnit);
	fakeUnit.unit = unit;
	// actual_tps_fee is null
	db.query(`INSERT INTO units (unit, headers_commission, payload_commission, is_free, main_chain_index, is_stable, is_on_main_chain, witness_list_unit, witnessed_level, level, timestamp, version) VALUES ('${unit}', 300, 300, 0, 500, 1, 1, 'oj8yEksX9Ubq7lLc+p6F2uyHUuynugeVq4+ikT67X6E=', 450, 500, 1.5e9, '4.0')`, () => {
		const batch = kvstore.batch();
		const jointJson = JSON.stringify({ unit: fakeUnit });
		batch.put('j\n' + unit, jointJson);
		batch.write(function () {
			const trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: {} };
			let stateVars = {};
			evalFormulaWithVars({ conn: db, formula: `$u = unit['${unit}']; require($u, 'no unit'); $fee = $u.actual_tps_fee; $fee`, trigger: trigger, locals: {}, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops) => {
				t.deepEqual(res, false);
				t.deepEqual(complexity, 2);
				t.end();
			})
		});
	});
});

test.cb('unit not found', t => {
	var db = require("../db");
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: db, formula: `unit['4ne7myhibBARgaA/PPwynnK408bmY7ypL/+X+tp0IqU='].authors[0].address`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('unit and response_unit', t => {
	var db = require("../db");
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	var objResponseUnit = { unit: 'C2sUTptm3d55Q9qTYau4Wdq1ppLgZEC2snsVv78krkE=', authors: [{ address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }], messages: [{ app: 'profile', payload: { humidity: 78 } }, { app: 'payment', payload: { outputs: [{ address: 'OYW2XTDKSNKGSEZ27LMGNOPJSYIXHBHC', amount: 5000 }] } }] };
	evalFormulaWithVars({ conn: db, formula: `var['x'] = unit[response_unit].authors[0].address || ' ' || unit[response_unit].messages[[.app='profile']].payload.humidity;`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', bStatementsOnly: true, bStateVarAssignmentAllowed: true, objResponseUnit}, (res, complexity, count_ops) => {
		t.deepEqual(res, true);
		t.deepEqual(stateVars.MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU.x.value, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU 78');
		t.deepEqual(complexity, 4);
		t.end();
	})
});

test('strings in arithmetic operations', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `4 + substring('as3', 2)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 7);
		t.deepEqual(complexity, 1);
	})
});

test('strings in max', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `max(4, substring('as5', 2))`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 5);
		t.deepEqual(complexity, 1);
	})
});

test('strings in round', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `round(substring('as5.7', 2))`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 6);
		t.deepEqual(complexity, 1);
	})
});

test('non-number strings in round', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `round(substring('as5.7', 1))`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('convert to number with +', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `typeof(+substring('as5.7', 2))`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'number');
		t.deepEqual(complexity, 1);
	})
});

test('substring with string index that looks like a number', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `substring('abcdef', '2', '3')`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'cde');
		t.deepEqual(complexity, 1);
	})
});

test('substring with fractional index', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `substring('abcdef', 2.5)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 1);
	})
});

test('boolean to number with +', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `+trigger.data`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 0);
		t.deepEqual(complexity, 1);
	})
});

test('to_upper', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `to_upper(!trigger.data)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'TRUE');
		t.deepEqual(complexity, 1);
	})
});

test('to_lower', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `to_lower('aSdF')`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'asdf');
		t.deepEqual(complexity, 1);
	})
});

test.cb('exists', t => {
	var trigger = { data: {x: 0} };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=false; exists('aSdF') || ' ' || exists(trigger.data.x) || ' ' || exists(trigger.data.y) || ' ' || exists(var['x']) || ' ' || exists($x) || ' ' || exists(!$x) || ' ' || exists($y)`, trigger: trigger, locals: { y: false }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'true true false false false true false');
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test('number_of_responses', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `number_of_responses`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 0);
		t.deepEqual(complexity, 1);
	})
});

test('length of previous_aa_responses', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `length(previous_aa_responses)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 0);
		t.deepEqual(complexity, 1);
	})
});

test('element of previous_aa_responses', t => {
	var trigger = { };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `previous_aa_responses[0]`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 1);
	})
});

test('params', t => {
	var trigger = { };
	var params = { abc: 'qqq'};
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `params.abc`, trigger: trigger, params, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'qqq');
		t.deepEqual(complexity, 1);
	})
});

test('params deep', t => {
	var trigger = { };
	var params = { abc: ['xx', 'yy']};
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `params.abc[1]`, trigger: trigger, params, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'yy');
		t.deepEqual(complexity, 1);
	})
});

test('params very deep', t => {
	var trigger = { };
	var params = { abc: ['xx', {zz: {dd: 8}}]};
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `params.abc[2] || params.abc.1['z'||'z'].dd`, trigger: trigger, params, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'false8');
		t.deepEqual(complexity, 1);
	})
});

test.cb('definition', t => {
	var db = require("../db");
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: db, formula: `definition[this_address][1].bounce_fees`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 20000);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('definition invalid', t => {
	var db = require("../db");
	var trigger = { address: "I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT", data: { messages: [{app: 'payment', payload: {asset: 'sss', outputs: [{amount: '1000', address: 'ADDR'}]}}, {app: 'profile', payload: {name: 'John', age: 88}}, {app: 'payment', payload: {outputs: [{amount: 5000, address: 'ADDR2'}]}},] }  };
	var stateVars = {};
	evalFormulaWithVars({ conn: db, formula: `definition['non-addr'][1].bounce_fees`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, false);
		t.end();
	})
});

function getRandomString(){
	return crypto.randomBytes(12).toString("base64");
}

function getRandomInt(min, max) {
	return Math.floor(Math.random() * (max+1 - min)) + min;
}
	
function createMerkleSet() {
	var len = getRandomInt(1, 10000);
	var index = getRandomInt(0, len-1);
	var arrElements = [];
	for (var i = 0; i < len; i++)
		arrElements.push(getRandomString());
	return {
		element: arrElements[index],
		proof: merkle.getMerkleProof(arrElements, index)
	};
}

test('is_valid_merkle_proof obj', t => {

	var merkleSet = createMerkleSet();
	var trigger = { data: { proof: merkleSet.proof, element: merkleSet.element } };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `is_valid_merkle_proof(trigger.data.element, trigger.data.proof)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 2);
	})
});

test('is_valid_merkle_proof string', t => {

	var merkleSet = createMerkleSet();
	var trigger = { data: { proof: merkle.serializeMerkleProof(merkleSet.proof), element: merkleSet.element } };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `is_valid_merkle_proof(trigger.data.element, trigger.data.proof)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 2);
	})
});

test('is_valid_merkle_proof string invalid', t => {

	var merkleSet = createMerkleSet();
	var trigger = { data: { proof: merkle.serializeMerkleProof(merkleSet.proof), element: merkleSet.element+'X' } };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `is_valid_merkle_proof(trigger.data.element, trigger.data.proof)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 2);
	})
});

test('is_valid_merkle_proof invalid proof without siblings', t => {

	var trigger = { data: { proof: { index: 0 }, element: 'element' } };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `is_valid_merkle_proof(trigger.data.element, trigger.data.proof)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 2);
	})
});

test('function', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=2; $f = ($a) => {$a+$x}; $f(3)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 5);
		t.deepEqual(complexity, 1);
	})
});

test('function uninitialized var', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=2; $f = ($a) => {$a+$y}; $f(3)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function with attempted recursion', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=2; $f = ($a) => {$a+$f(1)}; $f(3)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function with statements', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=2; $f = ($a) => {$y=$a+$x; 2*$y}; $f(3)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 10);
		t.deepEqual(complexity, 1);
	})
});

test('function with complexity 1', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=2; $f = ($a) => {$y=$a^$x; 2*$y}; $f(1)+$f(2)+$f(3)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 2*(1+4+9));
		t.deepEqual(complexity, 4);
	})
});

test('function with complexity 2', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	evalFormulaWithVars({ conn: null, formula: `$x=2; $f = ($a) => {$y=$a^$x; var['s']*$y}; $f(1)+$f(2)+$f(3)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 10*(1+4+9));
		t.deepEqual(complexity, 7);
	})
});

test('function never called', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=2; $f = ($a) => {$y=$a^$x; 2*$y}; $x`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 2);
		t.deepEqual(complexity, 1);
	})
});

test('function with identical arguments', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$x=2; $f = ($a, $a) => $a; $f($x)`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function with earlier locals', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	evalFormulaWithVars({ conn: null, formula: `$f = ($a) => {$y=$a^$x; 2*$y}; $f(1)+$f(2)+$f(3)`, trigger: trigger, locals: { x: 2 }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 2*(1+4+9));
		t.deepEqual(complexity, 4);
	})
});

test('calling a variable as function', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	var locals = { };
	var formula = `$g=8; $f = ($a) => {$x=$a; 2*$x}; $g(3)`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function with reassignment', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	var locals = { x: 2 };
	var formula = `$f = ($a) => {$x=$a; 2*$x}; $f(3)`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function with reassignment to arg', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	var locals = { x: 2 };
	var formula = `$f = ($a) => {$a=$x; 2*$x}; $f(3)`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function with reassignment to a conditionally assigned var', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	var locals = { };
	var formula = `if(false) $x=2; $f = ($a) => {$x=$a; 2*$x}; $f(3)`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function whose args shadow local variables', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	var locals = { };
	var formula = `$a=2; $f = ($a) => {$x=$a; 2*$x}; $f(3)`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function whose argument shadows a calculated local variable name', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	var locals = { };
	var formula = `\${'a'||''}=2; $f = ($a) => {$x=$a; 2*$x}; $f(3)`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function local var not visible outside its scope', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	var locals = { };
	var formula = `$f = ($a) => {$x=$a; 2*$x}; $y=$f(3); $z=$x; $y`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('local var can still be assigned to after a function declaration and call', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	var locals = { };
	var formula = `if(false) $x=2; $f = ($a) => {$y=$a; 2*$y}; $z=$f(3); if (true) $x=3; $z`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 6);
		t.deepEqual(complexity, 1);
	})
});

test('two functions with same named local vars', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	var locals = { };
	var formula = `$f1 = ($a) => {$y=$a; 2*$y}; $f2 = ($a) => {$y=$a; 3*$y}; $z=$f1(2)+$f2(2); $y=10; $w=$f1(3); $z||" "||$w`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, "10 6");
		t.deepEqual(complexity, 1);
	})
});

test('two functions calling each other', t => {
	var trigger = { data: {  } };
	var stateVars = {};
	var locals = { };
	var formula = `
		$f1 = ($a) => {$y=$a; 2*$y};
		$f2 = ($a) => {3*$f1(2*$a)};
		$f2(2)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 24);
		t.deepEqual(complexity, 1);
	})
});

test('two functions calling each other with complexity', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f1 = ($a) => {
			$y = $a^2;
			var['s'] * $y
		};
		$f2 = ($a) => {
			$f1(2*$a) + $f1($a)
		};
		$f2(2)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 160 + 40);
		t.deepEqual(complexity, 5);
	})
});

test('function in function', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f2 = ($a) => {
			$f1 = ($b) => {
				$y = $b^2 + $a;
				var['s'] * $y
			};
			$f1(2*$a) + $f1($a)
		};
		$f2(2)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 180 + 60);
		t.deepEqual(complexity, 5);
	})
});

test('function with no arguments', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = 2;
		$f = () => {
			var['s']^3 * $x
		};
		$f()
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 2000);
		t.deepEqual(complexity, 3);
	})
});

test('function with two arguments', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x, $y) => {
			var['s']^3 * $x * $y
		};
		$f(3, 2)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 6000);
		t.deepEqual(complexity, 3);
	})
});

test('function with some args not passed', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x, $y, $z) => {
			var['s']^3 * $x * ($y + $z)
		};
		$f(3, 2)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 6000);
		t.deepEqual(complexity, 3);
	})
});

test('function with 2 args but passed 3', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x, $y) => {
			var['s']^3 * $x * $y
		};
		$f(3, 2, 1)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function with excessive arguments reports location', t => {
	const formula = "$get_order_id = ($order) => $order;\n$id = $get_order_id(trigger.data.order, trigger.data.order.last_ball_unit);";
	const expectedLocation = {
		line: 2,
		col: 7,
		offset: formula.lastIndexOf('$get_order_id'),
		length: '$get_order_id'.length,
	};
	validateFormula(formula, { bStatementsOnly: true }, result => {
		t.regex(result.error, /excessive arguments to func get_order_id$/);
		t.false(result.error.includes('source_location'));
		t.deepEqual(result.error_location, expectedLocation);
		result.error_location.offset = 0;
		validateFormula(formula, { bStatementsOnly: true }, cachedResult => {
			t.deepEqual(cachedResult.error_location, expectedLocation);
		});
	});
});

test('function with excessive arguments inside parentheses reports location', t => {
	const formula = "$get_order_id = ($order) => $order;\n$id = ($get_order_id(trigger.data.order, trigger.data.order.last_ball_unit));";
	validateFormula(formula, { bStatementsOnly: true }, result => {
		t.deepEqual(result.error_location, {
			line: 2,
			col: 8,
			offset: formula.lastIndexOf('$get_order_id'),
			length: '$get_order_id'.length,
		});
	});
});

test('calculated function name when declaring', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		\${'f'||''} = ($x) => {
			var['s']^3 * $x
		};
		$f(3)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('calculated function name when calling', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			var['s']^3 * $x
		};
		\${'f'||''}(3)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('return in function', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			if ($x<2)
				return $x;
			var['s']^3 * $x
		};
		$f(2) || " " || $f(1)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, "2000 1");
		t.deepEqual(complexity, 5);
	})
});

test('function without a return value', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$a = var['s']^3 * $x;
		};
		$f(2)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 3);
	})
});

test('empty function', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
		};
		$f(2)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 1);
	})
});

test('function with empty return', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			if ($x<2)
				return;
			$a = $x;
		};
		$f(1)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 1);
	})
});

test('function with state var assignments', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			var['s'] = $x;
			if ($x<2)
				return;
			$a = $x;
		};
		$f(1)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 2);
	})
});

test('function with state var assignments and a returned value', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			var['s'] = $x;
			if ($x<2)
				return $x;
			3 * $x
		};
		$f(1)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 1);
		t.deepEqual(complexity, 2);
	})
});

test('standalone function call', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			var['s'] = $x;
			if ($x<2)
				return;
			$a = $x;
		};
		$f(1);
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 2);
	})
});

test('standalone function call with return value', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			var['s'] = $x;
			if ($x<2)
				return 7;
			$a = $x;
			$a
		};
		$f(1);
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 2);
	})
});

test('referencing a function without calling it', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			var['s'] = $x;
			if ($x<2)
				return 7;
			$a = $x;
			$a
		};
		$r = $f;
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('referencing a function by calculated name without calling it', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			var['s'] = $x;
			if ($x<2)
				return 7;
			$a = $x;
			$a
		};
		$r = \${'f'||''};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('using a calculated name to assign a scalar value to a function', t => {
	var trigger = { data: { cond: 0 } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		if (trigger.data.cond) {
			$f = ($a) => $a + 1;
		}
		\${'f' || ''} = 42;
		var['result'] = $f(5);
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function that returns value using return statement, bStatementsOnly=true', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			var['s'] = $x;
			$a = $x;
			return $a;
		};
		$f(1);
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 2);
	})
});

test('function that returns value using return statement, bStatementsOnly=false', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$a = 2*$x;
			return $a;
		};
		$f(1)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 2);
		t.deepEqual(complexity, 1);
	})
});

test('function does not break subsequent return checks', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$a = 2*$x;
			return $a;
		};
		$y = $f(1);
		if ($y)
			return;
		$y
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function with statements after return', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$a = 2*$x;
			return $a;
			$b = 2*$a;
		};
		$f(1)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 2);
		t.deepEqual(complexity, 1);
	})
});

test('function with invalid body', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$a = 2*$x;
			4*$a
			$c = 6*$a;
			return $a;
		};
		$f(1)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('function composition', t => {
	var trigger = { data: {  } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$a = var['s']^2*$x;
			return $a;
		};
		$f($f(2))
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 20000);
		t.deepEqual(complexity, 5);
	})
});

test('function with objects in arguments', t => {
	var trigger = { data: { a: 6 } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$a = $x.a;
			return $a;
		};
		$f(trigger.data)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 6);
		t.deepEqual(complexity, 1);
	})
});

test('function with objects in return value', t => {
	var trigger = { data: { q: {a: 6} } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$q = $x.q;
			$q
		};
		$y = $f(trigger.data);
		$y.a
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 6);
		t.deepEqual(complexity, 1);
	})
});

test('function with objects in return value using return statement', t => {
	var trigger = { data: { q: {a: 6} } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$q = $x.q;
			return $q;
		};
		$y = $f(trigger.data);
		$y.a
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 6);
		t.deepEqual(complexity, 1);
	})
});

test('function with objects in return value and accessing the object fields inline', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = $x => {
			$q = $x.q;
			return $q;
		};
		$f(trigger.data).a
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 6);
		t.deepEqual(complexity, 1);
	})
});

test.cb('excessive complexity using functions', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$y = $x * var['s'];
			$y
		}; // complexity = 1

		$f2 = ( $x ) => {
			$x + $f ($x) * $f($x) + var['v1']
		}; // complexity = 3
		
		$f3 = ( $x ) => {
			$x + $f2 ($x) * $f2($x) - $f($x+1) - $f2(2*$x)
		}; // complexity = 10
		
		var['v1'] = $f(2);  // 2
		var['s'] = 3; // 3
		var['v2'] = $f3 ( 2 ); // 14
		var['v3'] = $f3 ( 2 ); // 25
		var['v3'] = $f3 ( 2 ); // 36
		var['v3'] = $f3 ( 2 ); // 47
		var['v3'] = $f3 ( 2 ); // 58
		var['v3'] = $f3 ( 2 ); // 69
		var['v3'] = $f3 ( 2 ); // 80
		var['v3'] = $f3 ( 2 ); // 91
		var['v3'] = $f ( 2 ); // 93
		var['v3'] = $f ( 2 ); // 95
		var['v3'] = $f ( 2 ); // 97
		var['v3'] = $f ( 2 ); // 99
		var['v3'] = $f ( 2 ); // 101
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 102);
		t.end();
	})
});

test('one-line function', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => $x^2;
		$f(5)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 25);
		t.deepEqual(complexity, 2);
	})
});

test('one-line function with parentheses around the body', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => ($x^2);
		$f(5)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 25);
		t.deepEqual(complexity, 2);
	})
});

test('one-line function without parentheses around a single argument', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = $x => $x^2;
		$f(5)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 25);
		t.deepEqual(complexity, 2);
	})
});

test('one-line function without parentheses around two arguments', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = $x, $y => $x+$y;
		$f(5, 2)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 7);
		t.deepEqual(complexity, 1);
	})
});

test('one-line function returning an object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {and: $x^2};
		$f(5)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, { and: 25 });
		t.deepEqual(complexity, 2);
	})
});

test('one-line function returning an array', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => [6, $x^2];
		$f(5)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, [6, 25]);
		t.deepEqual(complexity, 2);
	})
});

test('function returning an empty object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {{}};
		$f(5)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, { });
		t.deepEqual(complexity, 1);
	})
});

test('function without parentheses around two arguments', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = $x, $y => {$z=$x+$y; $z};
		$f(5, 2)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 7);
		t.deepEqual(complexity, 1);
	})
});

test('function that bounces', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = $x => {
			if ($x==1)
				bounce("==1");
		};
		$f(1)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 1);
	})
});

test('function that fails', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = $x => {
			($x==1) ? 1 : 2
		};
		$f(true)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 1);
	})
});

test('function defined in if', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		if (trigger.data.defineFunc) {
			$f = () => 1;
			$x = 2;
		}
		$f()
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 1);
	})
});

test('array', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$a = 2;
		$x = [22, 80+8, trigger.data.q, var['s'], [10*$a, $a]];
		$x.1 + $x[0] + $x[3] + $x.2.a + $x.4.1
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 88 + 22 + 10 + 6 + 2);
		t.deepEqual(complexity, 2);
	})
});

test('dictionary', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$a = 2;
		$x = {
			"key1": ["value1", 7],
			key2: "value2 " || trigger.data.q.a || ' ' || var['s'],
			key3: {
				d: trigger.data.q.a+$a,
				w: var['s'],
			}
		};
		$x.key1.0 || " " || $x['key2'] || " - " || $x.key3.d || " " || $x.key3.w
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 'value1 value2 6 10 - 8 10');
		t.deepEqual(complexity, 3);
	})
});

test('dictionary with numeric keys not allowed', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {
			2: "value2"
		};
		$x.2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('treating array as object not allowed', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$y = [8, 9];
		$y.b = 7; // treating array as object
		$y
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('dictionary with duplicate keys not allowed', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {
			key1: "value1",
			key1: "value2"
		};
		$x.key1
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('dictionary with numeric values', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$a = 2;
		$x = {
			"key1": 7,
		};
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, {key1: 7});
		t.deepEqual(complexity, 1);
	})
});

test('dictionary with keys containing reserved words', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {
			timestamp_to_string: 7,
			timestamp_to_stringa: 7,
			and: 7,
			anda: 7,
			asset: 7,
			asseta: 7,
			address: 7,
			addressasset: 7,
		};
		$x.timestamp_to_string
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 7);
		t.deepEqual(complexity, 1);
	})
});

test('dictionary with hasOwnProperty key', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {
			"key1": 7,
			hasOwnProperty: 8,
			key2: 9
		};
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, {key1: 7, hasOwnProperty: 8, key2: 9});
		t.deepEqual(complexity, 1);
	})
});

test('hasOwnProperty function', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$hasOwnProperty = $x => $x^2;
		$y = 6;
		$x = $hasOwnProperty(3);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 9);
		t.deepEqual(complexity, 2);
	})
});

test('dictionary with __proto__ key', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {
			"key1": 7,
			__proto__: 8,
			key2: 9
		};
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, JSON.parse('{ "key1": 7, "__proto__": 8, "key2": 9 }'));
		t.deepEqual(complexity, 1);
	})
});

test('assigning to __proto__ key', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {
			"key1": 7,
			key2: 9
		};
		$x.__proto__ = {"hasOwnProperty": 8, "z": 3};
		$x.abc = 16;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
	//	t.deepEqual(res, JSON.parse('{ "key1": 7, "__proto__": {"z": 3}, "key2": 9, "abc": 16 }')); // with Object.freeze(Object.prototype)
		t.deepEqual(res, JSON.parse('{ "key1": 7, "__proto__": {"hasOwnProperty": 8, "z": 3}, "key2": 9, "abc": 16 }'));
		t.deepEqual(complexity, 1);
	})
});

test('assigning to __proto__.hasOwnProperty key', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {
			"key1": 7,
			key2: 9
		};
	//	$x.__proto__ = {};
		$x.__proto__.hasOwnProperty = 8;
		$x.prototype.hasOwnProperty = 9;
		$x.abc = 16;
		$y = [8, 9];
	//	$y.b = 7; // treating array as object
		$y[] = 10;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, JSON.parse('{ "key1": 7, "__proto__": {"hasOwnProperty": 8}, "prototype": {"hasOwnProperty": 9}, "key2": 9, "abc": 16 }'));
		t.deepEqual(complexity, 1);
	})
});

test('__proto__ variable', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$__proto__ = 5;
		$x = 8;
		$__proto__ + 1
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		console.log(res);
		t.deepEqual(res, 6);
		t.deepEqual(complexity, 1);
	})
});

test('__proto__ function', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$__proto__ = $x => $x^2;
		$y = 6;
		$x = $__proto__(3);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 9);
		t.deepEqual(complexity, 2);
	})
});

test('__proto__ as function argument', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = $__proto__ => $__proto__^2;
		$x = $f(3);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 9);
		t.deepEqual(complexity, 2);
	})
});

test('mutating objects', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {
			and: 7,
		};
		$x.and = 8;
		$x.ff = 'gg';
		$x.o = {a: $x.ff};
		$x.ar = ['cc', $x.ff];
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, { and: 8, ff: 'gg', o: { a: 'gg' }, ar: ['cc', 'gg'] });
		t.deepEqual(complexity, 1);
	})
});

test('appending to arrays', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = [];
		$x[] = trigger.data.q;
		$x[] = 'f';
		$x[] = var['s'];
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, [{ a: 6 }, 'f', 10]);
		t.deepEqual(complexity, 2);
	})
});

test('mutating non-existent var', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x.a = 7;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('mutating a conditionally assigned var, should fail during evaluation, not validation', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		if (false)
			$x = {};
		$x.a = 7;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('appending non-existent var', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x[] = trigger.data.q;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('mutating a scalar', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = 5;
		$x.a = 6;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('mutating a scalar field', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a: 5};
		$x.a.b = 6;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('skipping array elements', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = [];
		$x[1] = 6;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('trying to get next element of an object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {};
		$x[] = 6;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('trying to get next element of an object deep', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:{}};
		$x.a[] = 6;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('skipping array elements deeper in the object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = [[]];
		$x[0][1] = 6;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('assigning a function to an abject field', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {};
		$x.f = ($a) => {2*$a};
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('assigning to a field of a function', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($a) => {2*$a};
		$f.s = 2;
		$f(2)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('setting deep object elements', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = [];
		$x[].a.b.c[].d = 6;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, [{ a: { b: { c: [{ d: 6 }] } } }]);
		t.deepEqual(complexity, 1);
	})
});

test('original object not mutated', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:5};
		$y = $x;
		$y.a = 6;
		$y.b = 16;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, { a: 5 });
		t.deepEqual(complexity, 1);
	})
});

test('object mutated by function', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($o) => {
			$o.b = 'bb';
			$o.a = $o.a + 2;
		};
		$x = {a:5};
		$f($x);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, { a: 7, b: 'bb' });
		t.deepEqual(complexity, 1);
	})
});

test('deleting from object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:5};
		delete($x, 'a');
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, { });
		t.deepEqual(complexity, 1);
	})
});

test('deleting non-existing key from object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:5};
		$x.b = 'bb';
		delete($x, $x.b||'rrr');
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, {a:5, b: 'bb' });
		t.deepEqual(complexity, 1);
	})
});

test('the original object not affected by deletion', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:5, b: 'bb'};
		$y = {x: $x};
		delete($y.x, 'b');
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, {a:5, b: 'bb' });
		t.deepEqual(complexity, 1);
	})
});

test('the original object not affected by deletion when copied by assignment', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:5, b: 'bb'};
		$y = {};
		$y.x = $x;
		delete($y.x, 'b');
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, {a:5, b: 'bb' });
		t.deepEqual(complexity, 1);
	})
});

test('new object not affected by deletion from the original', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:5, b: 'bb'};
		$y = {};
		$y.x = $x;
		delete($x, 'b');
		$y
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, { x: { a: 5, b: 'bb' } });
		t.deepEqual(complexity, 1);
	})
});

test('deletion from array', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = ['a', 'b', 'c'];
		delete($x, 1);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, ['a', 'c']);
		t.deepEqual(complexity, 1);
	})
});

test('deletion from array by a 0 index', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = ['a', 'b', 'c'];
		delete($x, 0);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, ['b', 'c']);
		t.deepEqual(complexity, 1);
	})
});

test('deletion from array by an out of range index', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = ['a', 'b', 'c'];
		delete($x, 3);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, ['a', 'b', 'c']);
		t.deepEqual(complexity, 1);
	})
});

test('deletion from array by a negative index', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = ['a', 'b', 'c'];
		delete($x, -1);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('deletion from array by a fractional index', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = ['a', 'b', 'c'];
		delete($x, 1.5);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('deletion from array by a string index that converts to number', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = ['a', 'b', 'c'];
		delete($x, '1');
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, ['a', 'c']);
		t.deepEqual(complexity, 1);
	})
});

test('deletion from object by an integer index', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {'2': 'aa', k: 'v'};
		delete($x, 2);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, { k: 'v' });
		t.deepEqual(complexity, 1);
	})
});

test('deletion from object by an object index', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {'2': 'aa', k: 'v'};
		delete($x, {d: 1});
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('deletion from non-var with object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {'2': 'aa', k: 'v'};
		delete($x.2 || 'a', 'k');
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('deletion from non-var without object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {'2': 'aa', k: 'v'};
		delete('a', 'k');
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('deletion from scalar', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = 6;
		delete($x, 'k');
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('deletion from non-existent var', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		delete($x, 'k');
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('keys of an object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {'2': 'aa', k: 'v', b: 'z'};
		keys($x)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, ['2', 'b', 'k']); // sorted
		t.deepEqual(complexity, 1);
	})
});

test('keys of an array', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = [5, 8];
		keys($x)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('keys of a non-object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = 'd';
		keys($x)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('length of an object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a: 8, b: 'j', c: {r: 6, q: 9}};
		length($x)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 3);
		t.deepEqual(complexity, 1);
	})
});

test('length of an array', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = [5, 'a'];
		length($x)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 2);
		t.deepEqual(complexity, 1);
	})
});

test('freezing an object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {'2': 'aa', k: 'v'};
		$x.3 = 8;
		freeze($x);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, { 2: 'aa', 3: 8, k: 'v' });
		t.deepEqual(complexity, 1);
	})
});

test('frozen and unfrozen equal objects compare equal', t => {
	var trigger = { data: { q: { a: 6 } } };
	var formula = `
		$x = {a: 1, b: [2, 3]};
		$y = {a: 1, b: [2, 3]};
		freeze($x);
		$x == $y AND !($x != $y)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals: {}, stateVars: {}, objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res) => {
		t.deepEqual(res, true);
	})
});

test('freezing a scalar', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = 8;
		freeze($x);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 8);
		t.deepEqual(complexity, 1);
	})
});

test('freezing a non-existent var', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		freeze($x);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('freezing an expression', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = 9;
		freeze($x*6);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('freezing an object field', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:8};
		freeze($x.a);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('mutating a frozen object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:8};
		freeze($x);
		$x.b = 9;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('mutating a conditionally frozen object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:8};
		if (1)
			freeze($x);
		$x.b = 9;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('freezing in a function', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:8};
		$f = ()=>{ freeze($x); };
		$f();
		$x.b = 9;
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('freezing in a function after assignment', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:8};
		$f = ()=>{ freeze($x); };
		$x.b = 9;
		$f();
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, {a:8, b:9});
		t.deepEqual(complexity, 1);
	})
});

test('freezing then trying to modify in a function', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:8};
		$f = ()=>{ $x.b=9; };
		freeze($x);
		$f();
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('freezing then trying to delete a field', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = {a:[8,7], b:9};
		freeze($x);
		delete($x.a, 0);
		$x
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	})
});

test('getter formula', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x)=>{
			$x.b=9;
			$x
		};
		$g = ($x)=>{
			$x^2 * var['s']
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, true);
		t.deepEqual(val_locals, {
			f: { type: 'func', props: { complexity: 0, count_ops: 3, count_args: 1 } },
			g: { type: 'func', props: { complexity: 2, count_ops: 5, count_args: 1 } },
		});
	})
});

test.cb('getter with allowed stuff', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x)=>{
			$x.b = timestamp + mci + storage_size - params.u + balance[base];
			$x
		};
		$g = ($x)=>{
			$y = $f($x)^2 * var['s'];
			return $y>0 ? $y : -$y;
		};
		$h = ($x, $y) => {
			$e = $x ? this_address || $g($y) || $x : $y || mci;
			if (asset['base'].exists)
				$s = $e;
			else{
				$d = $y || this_address;
				if ($d > 'ttt')
					return $d;
				if ($d > 'cc')
					bounce("in-function bounce");
				$s = $d || $e;
			}
			$s
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, true);
		t.deepEqual(complexity, 1);
		t.end();
	})
});

test('getter with trigger data', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x)=>{
			$x.b = trigger.data.q;
			$x
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with trigger address', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x)=>{
			$x.b = trigger.address;
			$x
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with trigger unit', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x)=>{
			$x.b = trigger.unit;
			$x
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with trigger output', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x)=>{
			$x.b = trigger.output[[asset=base]];
			$x
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with mc_unit', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$x.b = mc_unit;
			$x
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with number_of_responses', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$x.b = number_of_responses;
			$x
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with response_unit', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$x.b = response_unit;
			$x
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with state var assignment', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			var['d'] = $x;
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with response var assignment', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			response['d'] = $x;
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with top-level if', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		if (true)
			$f = ($x) => {
				$y = $x;
			};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with top-level return', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$y = $x;
		};
		return;
		$g = ($x) => {
			$z = $x;
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with top-level bounce', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($x) => {
			$y = $x;
		};
		bounce("done");
		$g = ($x) => {
			$z = $x;
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with non-constant top-level local var', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$a = 2*2;
		$f = ($x) => {
			$y = $x;
		};
		$g = ($x) => {
			$z = $x;
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with non-constant top-level local var this_address', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$a = this_address;
		$f = ($x) => {
			$y = $x;
		};
		$g = ($x) => {
			$z = $x;
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with non-constant top-level local var evaluated from state var', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$a = var['a'];
		$f = ($x) => {
			$y = $x;
		};
		$g = ($x) => {
			$z = $x;
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with non-constant top-level local var object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$a = {a: 9};
		$f = ($x) => {
			$y = $x;
		};
		$g = ($x) => {
			$z = $x;
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter with constant top-level local vars', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$a = 2;
		$b = 'str';
		$c = true;

		$f = ($x) => {
			$y = $x;
		};
		$g = ($x) => {
			$z = $x;
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, true);
	})
});

test('getters block with top-level delete', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$x = 5;
		delete($x, 1);
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getters block with top-level foreach', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		foreach([6, 8], 3, $x => {$x^2});
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('getter function with foreach and if', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$f = ($arr) => {
			foreach($arr, 3, $x => {});
			if (1) {

			}
		};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, bGetters: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, true);
	})
});

test('remote call with invalid address', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$remote_aa = 2;
		$b = $remote_aa.$f(3);
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('remote call with non-constant address', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$remote_aa = 'MXMEKGN37H5QO2AWHT7XRG6LHJVV'||'TAWU';
		$b = $remote_aa.$f(3);
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('remote call with conditionally assigned address', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		if (true)
			$remote_aa = 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU';
		$b = $remote_aa.$f(3);
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('remote call with non-existent var', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$b = $remote_aa.$f(3);
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('remote call with calculated var', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$remote_aa = 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU';
		$b = \${'rem'||'ote_aa'}.$f(3);
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('remote call with max complexity as number', t => {
	var formula = `
		$remote_aa = 'MXMEKGN37H5QO2AWHT7XRG6LHJVV'||'TAWU';
		$b = 1 || $remote_aa#7.$f(3);
	`;
	validateFormula(formula, { bAA: true, bStatementsOnly: true }, res => {
		t.deepEqual(res.error, false);
		t.deepEqual(res.complexity, 8);
	})
});

test('remote call with max complexity as fractional number', t => {
	var formula = `
		$remote_aa = 'MXMEKGN37H5QO2AWHT7XRG6LHJVV'||'TAWU';
		$b = $remote_aa#7.5.$f(3);
	`;
	validateFormula(formula, { bAA: true, bStatementsOnly: true }, res => {
		t.regex(res.error, /not valid remote complexity: 7\.5/);
	})
});

test('remote call with max complexity in a constant', t => {
	var formula = `
		$comp = 4;
		$b = 1 || ('MXMEKGN37H5QO2AWHT7XRG6LHJVV'||'TAWU')#$comp.$f(3);
	`;
	validateFormula(formula, { bAA: true, bStatementsOnly: true }, res => {
		t.deepEqual(res.error, false);
		t.deepEqual(res.complexity, 5);
	})
});

test('remote call with max complexity in a non-constant', t => {
	var formula = `
		$remote_aa = 'MXMEKGN37H5QO2AWHT7XRG6LHJVV'||'TAWU';
		$comp = 1+4;
		$b = 1 || $remote_aa#$comp.$f(3);
	`;
	validateFormula(formula, { bAA: true, bStatementsOnly: true }, res => {
		t.regex(res.error, /remote complexity var comp must be a constant/);
	})
});

test('remote call with max complexity', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$remote_aa = 'MXMEKGN37H5QO2AWHT7XRG6LHJVV'||'TAWU';
		$comp = 1+4;
		$b = 1 || $remote_aa#$comp.$f(3);
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('foreach', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$ar = [2, 5, 9];
		$ar2 = [];
		foreach($ar, 3, ($x) => {$ar2[] = $x^2;});
		$ar2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, [4, 25, 81]);
		t.deepEqual(complexity, 4);
	})
});

test('foreach that shadows vars', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$ar = [2, 5, 9];
		$x = 4;
		$ar2 = [];
		foreach($ar, 3, ($x) => {$ar2[] = $x^2;});
		$ar2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('foreach with index', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 5;
		$ar = [2, 5, 9];
		$ar2 = [];
		foreach($ar, $c, $i, $x => { $ar2[] = $x^$i + var['s']; } );
		$ar2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, [11, 15, 91]);
		t.deepEqual(complexity, 11);
	})
});

test('foreach with named function', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 5;
		$ar = [2, 5, 9];
		$ar2 = [];
		$f = $i, $x => { $ar2[] = $x^$i + var['s']; };
		foreach($ar, $c, $f);
		$ar2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, [11, 15, 91]);
		t.deepEqual(complexity, 11);
	})
});

test('foreach object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 5;
		$o = {a: 'hello', c: '!', b: 'world'};
		$o2 = {};
		foreach($o, $c, $key, $val => { $o2[$key] = to_upper($val); } );
		$o2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, {a: 'HELLO', b: 'WORLD', c: '!'});
		t.deepEqual(complexity, 2);
	})
});

test('foreach object named function', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 5;
		$o = {a: 'hello', c: '!', b: 'world'};
		$o2 = {};
		$f = $key, $val => { $o2[$key] = to_upper($val); };
		foreach($o, $c, $f);
		$o2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, {a: 'HELLO', b: 'WORLD', c: '!'});
		t.deepEqual(complexity, 2);
	})
});

test('foreach with oversized object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 2;
		$o = {a: 'hello', c: '!', b: 'world'};
		$o2 = {};
		$f = $key, $val => { $o2[$key] = to_upper($val); };
		foreach($o, $c, $f);
		$o2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});


test('foreach with oversized array', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$ar = [2, 5, 9];
		$ar2 = [];
		foreach($ar, 2, ($x) => {$ar2[] = $x^2;});
		$ar2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('foreach with too large length', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$ar = [2, 5, 9];
		$ar2 = [];
		$c = 101;
		foreach($ar, $c, ($x) => {$ar2[] = $x;});
		$ar2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('foreach with non-constant length', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$ar = [2, 5, 9];
		$ar2 = [];
		foreach($ar, length($ar), ($x) => {$ar2[] = $x;});
		$ar2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('foreach invalid remote function', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$ar = [2, 5, 9];
		$ar2 = [];
		$remote_aa = "BAD_ADDRESS";
		foreach($ar, 3, $remote_aa.$f);
		$ar2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
	})
});

test('foreach deep object named function', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 5;
		$o = { q: {a: 'hello', c: '!', b: 'world'} };
		$o2 = {};
		$f = $key, $val => { $o2.z[$key] = to_upper($val); };
		foreach($o.q, $c, $f);
		$o2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, { z: { a: 'HELLO', b: 'WORLD', c: '!' } });
		t.deepEqual(complexity, 2);
	})
});

test('map over array', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 3;
		$ar = [2, 5, 9];
		$ar2 = map($ar, $c, $x => $x^2);
		$ar2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, [4, 25, 81]);
		t.deepEqual(complexity, 4);
	})
});

test('map over object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 3;
		$o = {c: 2, a: 5, b: 9};
		$o2 = map($o, $c, $x => $x^2);
		$o2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, { c: 4, a: 25, b: 81 });
		t.deepEqual(complexity, 4);
	})
});

test('filter over array', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 3;
		$ar = [2, 5, 9];
		$ar2 = filter($ar, $c, $x => $x > 2);
		$ar2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, [5, 9]);
		t.deepEqual(complexity, 2);
	})
});

test('filter over object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 3;
		$o = {c: 2, a: 5, b: 9};
		$o2 = filter($o, $c, $x => $x>2);
		$o2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, { a: 5, b: 9 });
		t.deepEqual(complexity, 2);
	})
});

test('filter over object check that a copy is returned', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 3;
		$o = {c: {n:2}, a: {n:5}, b: {n:9, m:20}};
		$o2 = filter($o, $c, $x => $x.n > 2);
		$o.b.m = 30;
		$o2
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, { a: { n: 5 }, b: { n: 9, m: 20 } });
		t.deepEqual(locals.o.obj, { c: { n: 2 }, a: { n: 5 }, b: { n: 9, m: 30 } });
		t.deepEqual(complexity, 2);
	})
});

test('reduce over array', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 3;
		$ar = [2, 5, 9];
		$acc = reduce($ar, $c, ($acc, $x) => $acc + $x, 0);
		$acc
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, 16);
		t.deepEqual(complexity, 2);
	})
});

test('reduce over object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$c = 3;
		$o = {c: {n:2}, a: {n:5}, b: {n:9, m:20}};
		$acc = reduce($o, $c, $acc, $x => $acc + $x.n, 10);
		$acc
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, 26);
		t.deepEqual(complexity, 2);
	})
});

test('reduce over array whose elements are deleted during iteration', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$a = [1, 2, 3];
		$r = reduce($a, 5, ($acc, $e) => {delete($acc, 0); $acc}, $a);
		$r
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, []);
	})
});

test('reduce over object whose keys are deleted during iteration', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$o = {a: 1, b: 2, c: 3};
		$r = reduce($o, 5, ($acc, $k, $v) => {delete($acc, 'b'); $acc}, $o);
		$r
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, {a: 1, c: 3});
	})
});

test('reduce over object whose current key is deleted during iteration', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$o = {a: 1, b: 2, c: 3};
		$r = reduce($o, 5, ($acc, $k, $v) => {delete($acc, $k); $acc}, $o);
		$r
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, {});
	})
});

test.cb('objects in state vars', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$o = {c: 2, a: 5, b: 9};
		var['ob'] = $o;
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, true);
		t.deepEqual(stateVars.MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU.ob.value.obj, {c: 2, a: 5, b: 9});
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('read object state var', t => {
	var formula = `
		$s = var[I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT]['structured'];
		$s.1.qq = 'pp';
		$s
	`;
	evalFormulaWithVars({ formula, trigger: {}, locals: {volume: 100}, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, [5, {s: 8, w: 'cc', qq: 'pp'}]);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('object state var += to object', t => {
	var formula = `
		var['structured'] += 1;
	`;
	evalFormulaWithVars({ formula, trigger: {}, locals: {volume: 100}, objValidationState, bStatementsOnly: true, bStateVarAssignmentAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity) => {
		t.deepEqual(res, null);
		t.end();
	})
});

test.cb('object state var += object', t => {
	var formula = `
		var['price'] += {a: 9};
	`;
	evalFormulaWithVars({ formula, trigger: {}, locals: {volume: 100}, objValidationState, bStatementsOnly: true, bStateVarAssignmentAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity) => {
		t.deepEqual(res, null);
		t.end();
	})
});

test('concat two arrays', t => {
	var formula = `
		[4, 6] || [3, 1, {a:9}]
	`;
	evalFormulaWithVars({ formula, trigger: {}, locals: {volume: 100}, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, [4, 6, 3, 1, { a: 9 }]);
		t.deepEqual(complexity, 1);
	})
});

test('concat two objects', t => {
	var formula = `
		{x: 1, y: 7} || {s:[], y: 8, a:9}
	`;
	evalFormulaWithVars({ formula, trigger: {}, locals: {volume: 100}, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, {x: 1, s:[], y: 8, a:9});
		t.deepEqual(complexity, 1);
	})
});

test('concat 3 objects', t => {
	var formula = `
		{x: 1, y: 7} || {y: 8, a:9} || {d: 3, y: 9}
	`;
	evalFormulaWithVars({ formula, trigger: {}, locals: {volume: 100}, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, { x: 1, y: 9, a: 9, d: 3 });
		t.deepEqual(complexity, 1);
	})
});

test('concat object and array', t => {
	var formula = `
		{x: 1, y: 7} || [3, 1, {a:9}]
	`;
	evalFormulaWithVars({ formula, trigger: {}, locals: {volume: 100}, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 1);
	})
});

test('concat object and number', t => {
	var formula = `
		{x: 1, y: 7} || 3
	`;
	evalFormulaWithVars({ formula, trigger: {}, locals: {volume: 100}, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, (res, complexity) => {
		t.deepEqual(res, "true3");
		t.deepEqual(complexity, 1);
	})
});

test.cb('concat array in state vars', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		var['structured'] ||= [3, 5];
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, true);
		t.deepEqual(stateVars.I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT.structured.value.obj, [5, {s: 8, w: 'cc'}, 3, 5]);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('double concat array in state vars', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		var['structured'] ||= [3, 5];
		var['structured'] ||= ["bb"];
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, true);
		t.deepEqual(stateVars.I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT.structured.value.obj, [5, {s: 8, w: 'cc'}, 3, 5, 'bb']);
		t.deepEqual(complexity, 3);
		t.end();
	})
});

test.cb('concat object in state vars', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		var['ob'] = {x:3, y: "s"};
		var['ob'] ||= {x: "b", z: 8};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, true);
		t.deepEqual(stateVars.I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT.ob.value.obj, {x: "b", y: "s", z: 8});
		t.deepEqual(complexity, 3);
		t.end();
	})
});

test.cb('concat object to array in state vars', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		var['structured'] ||= {d: "bb"};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('concat object to number in state vars', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		var['price'] ||= {d: "bb"};
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, true);
		t.deepEqual(stateVars.I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT.price.value, "0.000678901234567true");
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('concat number to array in state vars', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		var['structured'] ||= 6;
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState, bStateVarAssignmentAllowed: true, bStatementsOnly: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, true);
		t.deepEqual(stateVars.I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT.structured.value, "true6");
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test('reverse an array', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		reverse([4, 8, {a:9}, 3])
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, [3, { a: 9 }, 8, 4]);
		t.deepEqual(complexity, 1);
	})
});

test('reverse an array: copy returned', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$a = [4, 8, {a:9}, 3];
		$b = reverse($a);
		$a[2].a = 10;
		$b
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, [3, { a: 9 }, 8, 4]);
		t.deepEqual(locals.a.obj, [4, 8, { a: 10 }, 3]);
		t.deepEqual(complexity, 1);
	})
});

test('reverse an object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		reverse({s:7, g:2})
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 1);
	})
});

test('reverse a scalar', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		reverse("hh")
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 1);
	})
});

test('split', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		split("qw,une,7,z", ",")
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, ['qw', 'une', '7', 'z']);
		t.deepEqual(complexity, 1);
	})
});

test('split with limit', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		split("qw,une,7,z", ",", 2)
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, ['qw', 'une']);
		t.deepEqual(complexity, 1);
	})
});

test('split a number', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		split(6655, "")
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, ['6', '6', '5', '5']);
		t.deepEqual(complexity, 1);
	})
});

test('split an object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		split({}, "")
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, ['t', 'r', 'u', 'e']);
		t.deepEqual(complexity, 1);
	})
});

test('join an array', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		join([2, "aa", 1], "--")
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, "2--aa--1");
		t.deepEqual(complexity, 1);
	})
});

test('join an object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		join({z: 3, a: 'dd', s: false}, "--")
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, "dd--false--3");
		t.deepEqual(complexity, 1);
	})
});

test('join with non-scalars', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		join({z: 3, a: [5], s: 'q'}, "--")
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 1);
	})
});

test('join non-object', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		join("ccc", "--")
	`;
	evalFormulaWithVars({ conn: null, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, null);
		t.deepEqual(complexity, 1);
	})
});

test.cb('is_valid_signed_package with empty definition', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = { };
	var formula = `
		$pkg = {
			signed_message: 'crash',
			last_ball_unit: 'oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0=',
			authors: [{
				address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU',
				definition: {},
				authentifiers: {r: 'deadbeef'}
			}]
		};
		$result = is_valid_signed_package($pkg, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU');
		$result
	`;
	evalFormulaWithVars({ conn: db, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('is_valid_signed_package with bad merkle', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = {};
	var maliciousDefinition = ["in merkle", [['ZQFHJXFWT2OCEBXF26GFXJU4MPASWPJT'], "feed_name", 42]];
	var freshAddr = objectHash.getChash160(maliciousDefinition);

	var formula = `
		$pkg = {
			signed_message: "test",
			last_ball_unit: 'oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0=',
			authors: [{
				address: '${freshAddr}',
				definition: ${JSON.stringify(maliciousDefinition)},
				authentifiers: {r: "abc"}
			}]
		};
		$result = is_valid_signed_package($pkg, '${freshAddr}');
		$result
	`;
	evalFormulaWithVars({ conn: db, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('is_valid_signed_package with bad hash authentifier', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = {};
	var pubkey = crypto.randomBytes(33).toString('base64');
	var validHash = crypto.createHash('sha256').update('test', 'utf8').digest('base64');

	var maliciousDefinition = ["and", [
		["sig", {pubkey: pubkey}],
		["hash", {hash: validHash}],
		["seen address", 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT'],
	]];

	var freshAddr = objectHash.getChash160(maliciousDefinition);

	var formula = `
		$pkg = {
			signed_message: "test",
			last_ball_unit: 'oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0=',
			authors: [{
				address: '${freshAddr}',
				definition: ${JSON.stringify(maliciousDefinition)},
				authentifiers: {"r.0": "dummy_signature", "r.1": 42}
			}]
		};
		$result = is_valid_signed_package($pkg, '${freshAddr}');
		$result
	`;
	evalFormulaWithVars({ conn: db, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 2);
		t.end();
	})
});


test.cb('is_valid_signed_package with duplicate addresses', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = { MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU: { s: { value: new Decimal(10) } } };
	var locals = {};
	var pubkey = crypto.randomBytes(33).toString('base64');

	var innerDefinition = ["sig", { pubkey: pubkey }];
	var innerAddr = objectHash.getChash160(innerDefinition);
	var outerDefinition = ["address", innerAddr];
	var outerAddr = objectHash.getChash160(outerDefinition);

	var formula = `
		$pkg = {
			signed_message: "test",
			last_ball_unit: 'oXGOcA9TQx8Tl5Syjp1d5+mB4xicsRk3kbcE82YQAS0=',
			authors: [
				{
					address: '${outerAddr}',
					definition: ${JSON.stringify(outerDefinition)},
					authentifiers: {"r": "dummy_signature"}
				},
				{
					address: '${innerAddr}',
					definition: ${JSON.stringify(innerDefinition)},
					authentifiers: {"r": "dummy_signature"}
				},
				{
					address: '${innerAddr}',
					definition: ${JSON.stringify(innerDefinition)},
					authentifiers: {"r": "dummy_signature"}
				}
			]
		};
		$result = is_valid_signed_package($pkg, '${outerAddr}');
		$result
	`;
	evalFormulaWithVars({ conn: db, formula, trigger, locals, stateVars, objValidationState,  bObjectResultAllowed: true, address: 'I2ADHGP4HL6J37NQAD73J7E5SKFIXJOT' }, (res, complexity, count_ops, val_locals) => {
		t.deepEqual(res, false);
		t.deepEqual(complexity, 2);
		t.end();
	})
});

test.cb('output amount filter must not mutate payment output.amount', t => {
	const messages = [{
		app: 'payment',
		payload: {
			inputs: [{
				unit: 'p+U9OB+JOCW5/7hXiRpVw65HwzFprNfj68PCy/7BR6A=',
				message_index: 0,
				output_index: 1
			}],
			outputs: [
				{ address: 'GFK3RDAPQLLNCMQEVGGD2KCPZTLSG3HN', amount: 1 },
				{ address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', amount: 19088 }
			]
		}
	}];

	t.is(typeof messages[0].payload.outputs[0].amount, 'number');

	evalFormula(
		null,
		'output[[amount=1]].address',
		messages,
		objValidationState,
		'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU',
		res => {
			t.is(res, 'GFK3RDAPQLLNCMQEVGGD2KCPZTLSG3HN');

			// Security invariant: formula evaluation should be read-only.
			t.is(typeof messages[0].payload.outputs[0].amount, 'number');

			t.end();
		}
	);
});

test.cb('deeply nested array', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = {};
	const depth = 2000;
	evalFormulaWithVars({ conn: db, formula: `${'['.repeat(depth)}1${']'.repeat(depth)}`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	//	t.deepEqual(complexity, 1);
	//	t.deepEqual(count_ops, depth + 1);
		t.end();
	})
});

test.cb('deeply nested dictionary', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = {};
	const depth = 2000;
	evalFormulaWithVars({ conn: db, formula: `${'{a:'.repeat(depth)}1${'}'.repeat(depth)}`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	//	t.deepEqual(complexity, 1);
	//	t.deepEqual(count_ops, depth + 1);
		t.end();
	})
});

test.cb('deeply nested max', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = {};
	const depth = 2000;
	evalFormulaWithVars({ conn: db, formula: `${'max('.repeat(depth)}1${')'.repeat(depth)}`, trigger: trigger, locals: {  }, stateVars: stateVars, bStatementsOnly: false
	, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	//	t.deepEqual(complexity, 1);
	//	t.deepEqual(count_ops, depth + 1);
		t.end();
	})
});

test.cb('deeply nested if', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = {};
	const depth = 2000;
	evalFormulaWithVars({ conn: db, formula: `${'if(1){'.repeat(depth)}return;${'}'.repeat(depth)}`, trigger: trigger, locals: {  }, stateVars: stateVars, bStatementsOnly: true, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	//	t.deepEqual(complexity, 1);
	//	t.deepEqual(count_ops, 2 * (depth + 1));
		t.end();
	})
});

test.cb('long sum', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = {};
	const count = 2000;
	evalFormulaWithVars({ conn: db, formula: `1${'+1'.repeat(count)}`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, null);
	//	t.deepEqual(complexity, 1);
	//	t.deepEqual(count_ops, count + 1);
		t.end();
	})
});

test.cb('max with large number of arguments', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = {};
	const count = 15000000;
	const start_ts = Date.now();
	evalFormulaWithVars({ conn: db, formula: `max(1${',1'.repeat(count)})`, trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		console.log(`count ${count} execution time: ${(Date.now() - start_ts) / 1000} s`);
		t.deepEqual(res, null);
		t.end();
	})
});

test.cb('deeply nested parentheses', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = {};
	const count = 1000000;
	const start_ts = Date.now();
	evalFormulaWithVars({ conn: db, formula: '('.repeat(count) + '1' + ')'.repeat(count), trigger: trigger, locals: {  }, stateVars: stateVars,  objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		console.log(`count ${count} execution time: ${(Date.now() - start_ts) / 1000} s`);
		t.deepEqual(res, null);
		t.end();
	})
});

// ternary_expr and Exp used to be right-recursive rules (`ternary_expr -> or_expr "?" expr ":" ternary_expr | or_expr`,
// `Exp -> P "^" Exp | P`), which caused superlinear (worse than quadratic) parse time for chains of "?:"/"^".
// They were rewritten with the same kleene-star + fold-in-postprocessor pattern used elsewhere in this grammar
// for lists (e.g. expr_list), with a cap of 1000 chained operators. These tests check that the rewritten grammar
// still produces the same (right-associative) results as the original grammar for nested ternaries and nested ^.

test('nested ternary is right-associative', t => {
	// right (correct): 1==1 ? 5 : ... short-circuits to 5
	// if it were mis-associated as (1==1?5:1==2)?20:30, the numeric condition 5 would be coerced to true and yield 20 instead
	evalFormula(null, "1==1 ? 5 : 1==2 ? 20 : 30", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 5);
	});
});

test('nested ternary falls through to the final else', t => {
	evalFormula(null, "1==2 ? 5 : 1==2 ? 20 : 30", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 30);
	});
});

test('nested exponent is right-associative: 2^3^2', t => {
	// right (correct): 2^(3^2) = 2^9 = 512; left-assoc would give (2^3)^2 = 64
	evalFormula(null, "2^3^2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 512);
	});
});

test('nested exponent is right-associative: 2^2^2^2', t => {
	// right (correct): 2^(2^(2^2)) = 2^(2^4) = 2^16 = 65536; left-assoc would give ((2^2)^2)^2 = 256
	evalFormula(null, "2^2^2^2", [], objValidationState, "MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU", res => {
		t.deepEqual(res, 65536);
	});
});

test.cb('deep ternary chain resolves the correct branch', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = {};
	const depth = 80, trueIndex = 40; // stays under the unrelated 100-level AST recursion depth cap in validation.js
	var parts = [];
	for (var i = 0; i < depth; i++)
		parts.push((i === trueIndex ? '1==1' : '1==2') + '?' + (100 + i) + ':');
	var formula = parts.join('') + '999';
	evalFormulaWithVars({ conn: db, formula: formula, trigger: trigger, locals: {  }, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 100 + trueIndex);
		t.end();
	})
});

test.cb('deep exponent chain evaluates without blowing up', t => {
	var trigger = { data: { q: { a: 6 } } };
	var stateVars = {};
	const depth = 10; // the grammar cap on chained exponents
	var formula = '1^'.repeat(depth) + '2'; // 1^(1^(...^(1^2))) = 1 regardless of depth
	evalFormulaWithVars({ conn: db, formula: formula, trigger: trigger, locals: {  }, stateVars: stateVars, objValidationState: objValidationState, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, 1);
		t.end();
	})
});

test('ternary chain of exactly 100 parses (at the grammar cap)', t => {
	var results = parseWithGrammar('1?2:'.repeat(100) + '3');
	t.is(results.length, 1);
});

test('ternary chain of 101 is rejected by the grammar cap', t => {
	var error = t.throws(() => parseWithGrammar('1?2:'.repeat(101) + '3'));
	t.true(error.message.includes('too many nested ternary expressions'));
});

test('exponent chain of exactly 10 parses (at the grammar cap)', t => {
	var results = parseWithGrammar('1^'.repeat(10) + '1');
	t.is(results.length, 1);
});

test('exponent chain of 11 is rejected by the grammar cap', t => {
	var error = t.throws(() => parseWithGrammar('1^'.repeat(11) + '1'));
	t.true(error.message.includes('too many exponents'));
});

[
	['+', n => '1' + '+1'.repeat(n)],
	['-', n => '1' + '-1'.repeat(n)],
	['*', n => '1' + '*1'.repeat(n)],
	['/', n => '1' + '/1'.repeat(n)],
	['%', n => '1' + '%1'.repeat(n)],
	['||', n => '1' + '||1'.repeat(n)],
	['or', n => '1' + ' or 1'.repeat(n)],
	['and', n => '1' + ' and 1'.repeat(n)],
	['otherwise', n => '1' + ' otherwise 1'.repeat(n)],
	['!', n => '!'.repeat(n) + '1'],
	['not', n => 'not '.repeat(n) + '1'],
].forEach(([name, gen]) => {
	test('chain of ' + name + ' of exactly 1999 operators parses, 2001 are rejected', t => {
		t.is(parseWithGrammar(gen(1999)).length, 1);
		var error = t.throws(() => parseWithGrammar(gen(2001)));
		t.true(error.message.includes('too many chained'));
	});
});

test('left-assoc chain keeps its shape and line', t => {
	var results = parseWithGrammar('$a = 1\n+ 2\n- 3;');
	t.is(results.length, 1);
	var expr = results[0][1][0][2];
	t.is(expr[0], '-');
	t.is(expr[1][0], '+');
	t.is(expr.line, 1);
});

test('not chain folds right with the innermost not closest to the operand', t => {
	var results = parseWithGrammar('$a = !not 1;');
	var expr = results[0][1][0][2];
	t.is(expr[0], 'not');
	t.is(expr[1][0], 'not');
	t.true(expr[1][1].constructor.name === 'Decimal');
});

test('else-if chain of exactly 100 parses (at the grammar cap)', t => {
	var results = parseWithGrammar('if(1)$a=1;' + 'else if(1)$a=1;'.repeat(100) + 'else $a=2;');
	t.is(results.length, 1);
});

test('else-if chain of 101 is rejected by the grammar cap', t => {
	var error = t.throws(() => parseWithGrammar('if(1)$a=1;' + 'else if(1)$a=1;'.repeat(101) + 'else $a=2;'));
	t.true(error.message.includes('too many else-if clauses'));
});

test('else-if chain is parsed as right-nested ifelse with the final else innermost', t => {
	var results = parseWithGrammar('if(1)$a=1;\nelse\nif(2)$a=2;\nelse if(3)$a=3;\nelse $a=4;');
	t.is(results.length, 1);
	var first = results[0][1][0];
	t.is(first[0], 'ifelse');
	t.is(first.line, 1);
	var second = first[3];
	t.is(second[0], 'ifelse');
	t.is(second.line, 3);
	var third = second[3];
	t.is(third[0], 'ifelse');
	t.is(third.line, 4);
	t.is(third[3][0], 'local_var_assignment');
});

test('else after an else-if chain cannot be another if', t => {
	t.throws(() => parseWithGrammar('if(1)$a=1;else $a=2;else $a=3;'));
});

test('else binds to the nearest if', t => {
	var results = parseWithGrammar('if(1) if(2) $a=1; else $a=2;');
	t.is(results.length, 1);
	var outer = results[0][1][0];
	t.is(outer[3], null);
	t.is(outer[2][0], 'ifelse');
	t.is(outer[2][3][0], 'local_var_assignment');
});

test('else after an else-if with an unbraced if body binds to that inner if', t => {
	var results = parseWithGrammar('if(1) $a=1; else if(2) if(3) $a=2; else $a=3;');
	t.is(results.length, 1);
	var second = results[0][1][0][3];
	t.is(second[3], null);
	t.is(second[2][3][0], 'local_var_assignment');
});

test('braces override the nearest-if binding', t => {
	var results = parseWithGrammar('if(1) { if(2) $a=1; } else $a=2;');
	t.is(results.length, 1);
	t.is(results[0][1][0][3][0], 'local_var_assignment');
});

test('unbraced nested ifs: 100 parse, 101 are rejected', t => {
	t.is(parseWithGrammar('if(1)'.repeat(101) + '$a=1;' + 'else $a=2;'.repeat(101)).length, 1);
	var error = t.throws(() => parseWithGrammar('if(1)'.repeat(102) + '$a=1;' + 'else $a=2;'.repeat(102)));
	t.true(error.message.includes('nesting is too deep'));
});

[
	['parens', inner => '(' + inner + ')'],
	['an array', inner => '[' + inner + ']'],
	['a dictionary', inner => '{a: ' + inner + '}'],
	['a selector', inner => '$a[' + inner + ']'],
	['search params', inner => '$a[[.b= ' + inner + ']]'],
	['data_feed params', inner => 'data_feed[[oracles= ' + inner + ']]'],
	['in_data_feed params', inner => 'in_data_feed[[oracles= ' + inner + ']]'],
	['attestation params', inner => 'attestation[[attestors= ' + inner + ']]'],
	['input params', inner => 'input[[amount= ' + inner + ']].amount'],
	['output params', inner => 'output[[amount= ' + inner + ']].amount'],
	['a function expression body', inner => 'map(1, 1, ($x) => ' + inner + ')'],
	['a function block statement', inner => 'map(1, 1, ($x) => { $y = ' + inner + '; })'],
	['a function block return value', inner => 'map(1, 1, ($x) => { ' + inner + ' })'],
].forEach(([name, wrap]) => {
	test('AST depth is counted through ' + name, t => {
		const nots = '!'.repeat(1900) + ' ';
		t.is(parseWithGrammar(nots + wrap('1')).length, 1);
		const error = t.throws(() => parseWithGrammar(nots + wrap(nots + wrap('1'))));
		t.true(error.message.includes('expression is nested too deeply'));
	});
});

// the worst inputs the caps accept need ~110KB of stack (default is ~984KB); a stack overflow would make validity node-dependent
test('the largest accepted inputs parse in a quarter of the default stack', t => {
	const res = spawnSync(process.execPath, ['--stack-size=250', __dirname + '/_stack_margin.js'], { encoding: 'utf8', timeout: 120 * 1000 });
	t.is(res.status, 0, res.stdout + res.stderr);
});

test('formulas are parsed with the old grammar before pemCurvesFixMci and the new one after', t => {
	const dangling = 'if(1) if(2) $a=1; else $a=2;';
	t.is(formulaCommon.parseFormula(dangling, true).length, 1);
	t.is(formulaCommon.parseFormula(dangling, false).length, 2); // ambiguous in the old grammar
	const chain = '1' + '+1'.repeat(2001);
	t.throws(() => formulaCommon.parseFormula(chain, true));
	t.is(formulaCommon.parseFormula(chain, false).length, 1);
});

test.serial.cb('validation uses the old grammar below pemCurvesFixMci', t => {
	const formula = 'if(1) if(2) $a=1; else $a=2;';
	const opts = { bAA: true, bStatementsOnly: true, bStateVarAssignmentAllowed: true };
	constants.pemCurvesFixMci = 100000;
	validateFormula(formula, Object.assign({ mci: 1000 }, opts), res => {
		t.is(res.error, 'ambiguous grammar');
		validateFormula(formula, Object.assign({ mci: 100000 }, opts), res => {
			constants.pemCurvesFixMci = 0;
			t.falsy(res.error);
			t.end();
		});
	});
});

test('Decimal toStringTag', t => {
	evalFormulaWithVars({ formula: "trigger.data.poison", trigger: {data: {"poison":{"toStringTag":"[object Decimal]"}}}, locals: { a4: 100 }, objValidationState: objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU'}, (res, complexity, count_ops) => {
		t.deepEqual(res, {"toStringTag":"[object Decimal]"});
		t.deepEqual(count_ops, 3);
	})
});

// mutations through aliases (function arguments, foreach elements, search results) must be checked against the size of the root object
function evalAliasMutation(body, bPostFix, bDepthHelpers) {
	const address = 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU';
	let d = {};
	for (let i = 0; i < 24; i++)
		d = { a: d };
	let formula = body;
	if (bDepthHelpers) {
		// $h1($x) grows $x to depth 150 through the aliases of its leaves
		const leaf = '.a'.repeat(25);
		const N = 6;
		let funcs = '$d = trigger.data.d;\n$h' + N + ' = ($z) => { $z.a = $d; };\n';
		for (let k = N - 1; k >= 1; k--)
			funcs += '$h' + k + ' = ($z) => { $z.a = $d; $h' + (k + 1) + '($z' + leaf + '); };\n';
		formula = funcs + body;
	}
	const restoreFixMci = constants.pemCurvesFixMci;
	constants.pemCurvesFixMci = bPostFix ? 0 : 100000;
	return new Promise(resolve => {
		const vopts = { formula, complexity: 1, count_ops: 0, bAA: true, bStatementsOnly: true, mci: 1000, readGetterProps, locals: {} };
		formulaParser.validate(vopts, vres => {
			if (vres.error) {
				constants.pemCurvesFixMci = restoreFixMci;
				return resolve('validation error: ' + vres.error);
			}
			const trigger = { address, data: { s: 'a'.repeat(3000), d }, outputs: { base: 10000 } };
			const opts = { conn: db, formula, trigger, bStatementsOnly: true, objValidationState: _.clone(objValidationState), address };
			formulaParser.evaluate(opts, [], '', err => {
				constants.pemCurvesFixMci = restoreFixMci;
				resolve(err ? (err.formattedError ? err.formattedError.message : String(err)) : 'OK');
			});
		});
	});
}

const aliasTooBig = /tree of the mutated object is too big/;

const oversizedMutations = {
	'argument alias': `$f = ($x, $s) => { $x.s = $s; }; $o = {a: {}, p: trigger.data.s}; $f($o.a, trigger.data.s); bounce('NOT CAUGHT');`,
	'argument alias detached by assignment': `$f = ($r, $s) => { $r.a = {}; $s.x = trigger.data.s; }; $o = {a: {p: trigger.data.s, b: {}}}; $f($o, $o.a.b); bounce('NOT CAUGHT');`,
	'argument alias detached by delete': `$f = ($r, $s) => { delete($r, 'a'); $s.x = trigger.data.s; }; $o = {a: {p: trigger.data.s, b: {}}}; $f($o, $o.a.b); bounce('NOT CAUGHT');`,
	'argument alias detached by array delete': `$f = ($r, $s) => { delete($r.l, 0); $s.x = trigger.data.s; }; $o = {l: [{p: trigger.data.s, b: {}}]}; $f($o, $o.l[0].b); bounce('NOT CAUGHT');`,
	'foreach element': `$o = {l: [{}], p: trigger.data.s}; foreach($o.l, 3, ($e) => { $e.s = trigger.data.s; }); bounce('NOT CAUGHT');`,
	'search result': `$f = ($x, $s) => { $x.s = $s; }; $o = {l: [{k: 1, z: {}}], p: trigger.data.s}; $f($o.l[[.k = 1]][0].z, trigger.data.s); bounce('NOT CAUGHT');`,
};

Object.keys(oversizedMutations).forEach(name => {
	test.serial('mutation via ' + name + ' is checked against the root after pemCurvesFixMci', async t => {
		t.regex(await evalAliasMutation(oversizedMutations[name], true), aliasTooBig);
	});
});

const deepMutations = {
	'argument alias': `$o = {}; $h1($o); bounce('NOT CAUGHT');`,
	'foreach element': `$arr = [{}, {}]; foreach($arr, 2, ($i, $x) => { if ($i == 1) { $h1($x); $x.q = 1; bounce('NOT CAUGHT'); } });`,
	'foreach element deleted before its turn': `$arr = [{}, {}]; foreach($arr, 2, ($i, $x) => { if ($i == 0) { delete($arr, 1); } else { $h1($x); $x.q = 1; bounce('NOT CAUGHT'); } });`,
	'foreach element overwritten before its turn': `$arr = [{}, {}]; foreach($arr, 2, ($i, $x) => { if ($i == 0) { $arr[1] = {}; } else { $h1($x); $x.q = 1; bounce('NOT CAUGHT'); } });`,
	'foreach over dictionary, key deleted before its turn': `$o = {k1: {}, k2: {}}; foreach($o, 2, ($key, $x) => { if ($key == 'k1') { delete($o, 'k2'); } else { $h1($x); $x.q = 1; bounce('NOT CAUGHT'); } });`,
	'foreach element after an earlier element was deleted': `$arr = [{}, {}]; foreach($arr, 2, ($i, $x) => { if ($i == 0) { delete($arr, 0); } else { $h1($x); $x.q = 1; bounce('NOT CAUGHT'); } });`,
	'map element deleted before its turn': `$arr = [{}, {}]; $r = map($arr, 2, ($i, $x) => { if ($i == 0) { delete($arr, 1); return 0; } $h1($x); return length(json_stringify($x)); }); bounce('NOT CAUGHT ' || json_stringify($r));`,
	'search result': `$arr = [{a: 1}]; $f = ($x) => { $h1($x[0]); $x[0].q = 1; bounce('NOT CAUGHT'); }; $f($arr[[.a = 1]]);`,
	'search result with an element replaced in the copy': `$arr = [{a: 1}]; $f = ($x) => { $x[0] = {}; $h1($x[0]); $x[0].q = 1; bounce('NOT CAUGHT'); }; $f($arr[[.a = 1]]);`,
	'search result with an element deleted from the original': `$arr = [{a: 1}]; $f = ($x) => { delete($arr, 0); $h1($x[0]); $x[0].q = 1; bounce('NOT CAUGHT'); }; $f($arr[[.a = 1]]);`,
	'search result with a pushed element': `$arr = [{a: 1}]; $f = ($x) => { $x[] = {}; $h1($x[1]); $x[1].q = 1; bounce('NOT CAUGHT'); }; $f($arr[[.a = 1]]);`,
};

Object.keys(deepMutations).forEach(name => {
	test.serial('too deep mutation via ' + name + ' is checked against the root after pemCurvesFixMci', async t => {
		t.regex(await evalAliasMutation(deepMutations[name], true, true), aliasTooBig);
	});
});

test.serial('too deep mutation via an alias is not checked against the root before pemCurvesFixMci', async t => {
	const res = await evalAliasMutation(deepMutations['argument alias'], false, true);
	t.notRegex(res, aliasTooBig);
	t.regex(res, /NOT CAUGHT/);
});

const legitMutations = {
	'argument alias': `$f = ($x) => { $x.y = 1; }; $o = {a: {}}; $f($o.a); if ($o.a.y != 1) bounce('wrong'); bounce('DONE');`,
	'argument alias detached from the root': `$f = ($r, $s) => { delete($r, 'a'); $s.x = 5; }; $o = {a: {b: {}}}; $f($o, $o.a.b); bounce('DONE');`,
	'foreach element deleted before its turn': `$arr = [{}, {}]; foreach($arr, 2, ($i, $x) => { if ($i == 0) { delete($arr, 1); } else { $x.q = 1; } }); bounce('DONE');`,
	'search result': `$arr = [{a: 1}]; $f = ($x) => { $x[0].q = 1; $x[] = {}; $x[1].q = 2; }; $f($arr[[.a = 1]]); bounce('DONE');`,
	'map element': `$arr = [{}, {}]; $r = map($arr, 2, ($x) => { $x.q = 1; return $x; }); bounce('DONE');`,
};

Object.keys(legitMutations).forEach(name => {
	test.serial('small mutation via ' + name + ' is allowed after pemCurvesFixMci', async t => {
		const res = await evalAliasMutation(legitMutations[name], true);
		t.notRegex(res, aliasTooBig);
		t.regex(res, /DONE/);
	});
});

// a too deep input can be passed around but not stringified or built upon
function evalWithTooDeepObject(formula, bPostFix, cb) {
	let big = {};
	for (let i = 0; i < 150; i++)
		big = { a: big };
	const restoreFixMci = constants.pemCurvesFixMci;
	constants.pemCurvesFixMci = bPostFix ? 0 : 100000;
	evalFormulaWithVars({ formula, trigger: { data: { big } }, locals: {}, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
		constants.pemCurvesFixMci = restoreFixMci;
		cb(res);
	});
}

test.serial.cb('json_stringify of a too deep object fails after pemCurvesFixMci', t => {
	evalWithTooDeepObject('json_stringify(trigger.data.big)', true, res => {
		t.is(res, null);
		t.end();
	});
});

test.serial.cb('json_stringify of a too deep object is not checked before pemCurvesFixMci', t => {
	evalWithTooDeepObject('json_stringify(trigger.data.big)', false, res => {
		t.is(typeof res, 'string');
		t.end();
	});
});

[true, false].forEach(bPostFix => {
	const when = (bPostFix ? 'after' : 'before') + ' pemCurvesFixMci';

	test.serial.cb('too deep input can be the result ' + when, t => {
		evalWithTooDeepObject('trigger.data.big', bPostFix, res => {
			t.is(typeof res, 'object');
			t.end();
		});
	});

	test.serial.cb('too deep input can be returned from a function ' + when, t => {
		evalWithTooDeepObject('$f = () => trigger.data.big; $f()', bPostFix, res => {
			t.is(typeof res, 'object');
			t.end();
		});
	});

	test.serial.cb('too deep input can be concatenated if the result is small ' + when, t => {
		evalWithTooDeepObject('trigger.data || {big: 1}', bPostFix, res => {
			t.deepEqual(res, { big: 1 });
			t.end();
		});
	});

	test.serial.cb('too deep input cannot be concatenated if the result is too deep ' + when, t => {
		evalWithTooDeepObject('trigger.data || {x: 1}', bPostFix, res => {
			t.is(res, null);
			t.end();
		});
	});
});

// A result expression that is a literal false or '' is stored raw in the AST and used to be taken for a missing one

function evalAroundResultExprFix(formula, bPostFix, bStatementsOnly) {
	const restoreFixMci = constants.pemCurvesFixMci;
	constants.pemCurvesFixMci = bPostFix ? 0 : 100000;
	const restore = () => constants.pemCurvesFixMci = restoreFixMci;
	return new Promise(resolve => {
		const vopts = { formula, complexity: 1, count_ops: 0, bAA: true, bStatementsOnly, mci: 1000, readGetterProps, locals: {} };
		formulaParser.validate(vopts, vres => {
			if (vres.error) {
				restore();
				return resolve({ validation_error: vres.error });
			}
			const opts = { conn: db, formula, trigger: {}, bStatementsOnly, objValidationState: _.clone(objValidationState), address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' };
			formulaParser.evaluate(opts, [], '', (err, res) => {
				restore();
				resolve(err ? { error: err.formattedError ? err.formattedError.message : String(err) } : { res });
			});
		});
	});
}

const falsyResultExprs = [
	// formula, result after the fix, result before the fix
	["$f = () => { $a = 1; false }; $f()", { res: false }, { res: true }],
	["$f = () => { false }; $f()", { res: false }, { res: true }],
	["$f = () => { '' }; $f() || '|'", { res: '|' }, { res: 'true|' }],
	["$f = ($x) => { if ($x) return 'early'; false }; $f(0)", { res: false }, { res: true }],
	["$a = 1; false", { res: false }, { validation_error: 'result missing' }],
	["false", { res: false }, { validation_error: 'result missing' }],
	["''", { res: '' }, { validation_error: 'result missing' }],
];

const unaffectedResultExprs = [
	["$f = () => false; $f()", { res: false }],
	["$f = () => { return false; }; $f()", { res: false }],
	["$f = () => { $a = false; $a }; $f()", { res: false }],
	["$f = () => { 0 }; $f()", { res: 0 }],
	["$f = () => { $a = 1; }; $f()", { res: true }],
	["$f = () => { true }; $f()", { res: true }],
	["$f = () => { 'x' }; $f()", { res: 'x' }],
];

[true, false].forEach(bPostFix => {
	const when = bPostFix ? 'after pemCurvesFixMci' : 'before pemCurvesFixMci';

	falsyResultExprs.forEach(([formula, post, pre]) => {
		test.serial('falsy literal as the result expression ' + when + ': ' + formula, async t => {
			t.deepEqual(await evalAroundResultExprFix(formula, bPostFix, false), bPostFix ? post : pre);
		});
	});

	unaffectedResultExprs.forEach(([formula, expected]) => {
		test.serial('result expression not affected by the fix ' + when + ': ' + formula, async t => {
			t.deepEqual(await evalAroundResultExprFix(formula, bPostFix, false), expected);
		});
	});
});

test.serial('statements-only formula with a trailing falsy literal is accepted before pemCurvesFixMci and rejected after', async t => {
	t.deepEqual(await evalAroundResultExprFix("$a = 1; false", false, true), { res: true });
	t.deepEqual(await evalAroundResultExprFix("$a = 1; ''", false, true), { res: true });
	t.deepEqual(await evalAroundResultExprFix("$a = 1; false", true, true), { validation_error: 'should be statements only' });
	t.deepEqual(await evalAroundResultExprFix("$a = 1; ''", true, true), { validation_error: 'should be statements only' });
});

test.serial.cb('statements-only formula validated before pemCurvesFixMci still ignores a trailing falsy literal when evaluated after', t => {
	// evaluate without validating: the agent was defined before the fix and is triggered after it
	const opts = { conn: db, formula: "$a = 1; false", trigger: {}, bStatementsOnly: true, objValidationState: _.clone(objValidationState), address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' };
	formulaParser.evaluate(opts, [], '', (err, res) => {
		t.falsy(err);
		t.is(res, true);
		t.end();
	});
});

// An optional argument that is a literal false or '' used to be taken for an omitted one

const falsyOptionalArgs = [
	// formula, result after the fix, result before the fix
	["substring('abc', 1, false) || '|'", { validation_error: 'length in substring must be a number' }, { res: 'bc|' }],
	["substring('abc', 1, '')", { validation_error: 'length in substring must be a number' }, { res: 'bc' }],
	["json_stringify(split('a,b,c', ',', false))", { validation_error: 'limit in split must be a number' }, { res: '["a","b","c"]' }],
	["json_stringify(split('a,b,c', ',', ''))", { validation_error: 'limit in split must be a number' }, { res: '["a","b","c"]' }],
	// truthy literals of a wrong type were not taken for an omitted argument but are banned too
	["substring('abc', 1, true)", { validation_error: 'length in substring must be a number' }, { res: 'b' }],
	["substring('abc', 1, 'x')", { validation_error: 'length in substring must be a number' }, { error: 'length in substring cannot be a string' }],
	["json_stringify(split('a,b,c', ',', true))", { validation_error: 'limit in split must be a number' }, { error: 'bad type of limit: true' }],
	["json_stringify(split('a,b,c', ',', 'x'))", { validation_error: 'limit in split must be a number' }, { error: 'not a number: x' }],
	["timestamp_to_string(1700000000, false)", { validation_error: 'format must be string' }, { res: '2023-11-14T22:13:20Z' }],
	["timestamp_to_string(1700000000, '')", { validation_error: 'format must be date or time or datetime' }, { res: '2023-11-14T22:13:20Z' }],
];

const unaffectedOptionalArgs = [
	["substring('abc', 1)", { res: 'bc' }],
	["substring('abc', 1, 1)", { res: 'b' }],
	["substring('abc', 1, 0) || '|'", { res: '|' }],
	["substring('abc', 1, '1')", { res: 'b' }],
	["json_stringify(split('a,b,c', ',', '2'))", { res: '["a","b"]' }],
	["$n = false; substring('abc', 1, $n) || '|'", { res: '|' }],
	["json_stringify(split('a,b,c', ','))", { res: '["a","b","c"]' }],
	["json_stringify(split('a,b,c', ',', 2))", { res: '["a","b"]' }],
	["json_stringify(split('a,b,c', ',', 0))", { res: '[]' }],
	["$n = false; json_stringify(split('a,b,c', ',', $n))", { error: 'bad type of limit: false' }],
	["join(['a', 'b'], '-')", { res: 'a-b' }],
	["timestamp_to_string(1700000000)", { res: '2023-11-14T22:13:20Z' }],
	["timestamp_to_string(1700000000, 'date')", { res: '2023-11-14' }],
	["$fmt = ''; timestamp_to_string(1700000000, $fmt)", { error: 'format in timestamp_to_string must be date or time or datetime' }],
];

[true, false].forEach(bPostFix => {
	const when = bPostFix ? 'after pemCurvesFixMci' : 'before pemCurvesFixMci';

	falsyOptionalArgs.forEach(([formula, post, pre]) => {
		test.serial('falsy literal as an optional argument ' + when + ': ' + formula, async t => {
			t.deepEqual(await evalAroundResultExprFix(formula, bPostFix, false), bPostFix ? post : pre);
		});
	});

	unaffectedOptionalArgs.forEach(([formula, expected]) => {
		test.serial('optional argument not affected by the fix ' + when + ': ' + formula, async t => {
			t.deepEqual(await evalAroundResultExprFix(formula, bPostFix, false), expected);
		});
	});
});

// the asset of an input or output is in the payload of its message, not in the input or output itself
const customAsset = 's7GXNHSjRVIS6ohoDclYF/LbCnrRdBP429qLbBGWGMo=';
const messagesWithCustomAsset = objValidationState.arrAugmentedMessages.concat([{
	app: 'payment',
	payload_location: 'inline',
	payload: {
		asset: customAsset,
		inputs: [{ unit: 'p+U9OB+JOCW5/7hXiRpVw65HwzFprNfj68PCy/7BR6A=', message_index: 1, output_index: 0, type: 'transfer', amount: 777, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }],
		outputs: [{ address: 'GFK3RDAPQLLNCMQEVGGD2KCPZTLSG3HN', amount: 777 }],
	}
}]);

const assetOfPutCases = [
	// formula, result after the fix, result before the fix
	["output[[amount=777]].asset", customAsset, 'base'],
	["input[[amount=777]].asset", customAsset, 'base'],
	["output[[asset!=base]].asset", customAsset, 'base'],
	["output[[asset='" + customAsset + "']].asset == '" + customAsset + "'", true, false],
	["output[[amount=1]].asset", 'base', 'base'],
	["input[[asset=base]].asset", 'base', 'base'],
	["output[[amount=777]].amount", 777, 777],
	["output[[amount=777]].address", 'GFK3RDAPQLLNCMQEVGGD2KCPZTLSG3HN', 'GFK3RDAPQLLNCMQEVGGD2KCPZTLSG3HN'],
];

[true, false].forEach(bPostFix => {
	assetOfPutCases.forEach(([formula, post, pre]) => {
		test.serial('asset of an input or output ' + (bPostFix ? 'after' : 'before') + ' pemCurvesFixMci: ' + formula, async t => {
			const restoreFixMci = constants.pemCurvesFixMci;
			constants.pemCurvesFixMci = bPostFix ? 0 : 100000;
			try {
				const res = await new Promise(resolve => evalFormula(null, formula, messagesWithCustomAsset, objValidationState, 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU', resolve));
				t.deepEqual(res, bPostFix ? post : pre);
			}
			finally {
				constants.pemCurvesFixMci = restoreFixMci;
			}
		});
	});
});

test('a state var named __proto__ in assoc2stateVars and stateVars2assoc', t => {
	const formulaEvaluation = require('../formula/evaluation.js');
	const assoc = JSON.parse('{"a":1,"__proto__":5,"s":"str"}');
	const stateVars = formulaEvaluation.assoc2stateVars(assoc);
	t.deepEqual(Object.keys(stateVars).sort(), ['__proto__', 'a', 's']);
	t.deepEqual(Object.getPrototypeOf(stateVars), Object.prototype);
	const var_names = [];
	for (const var_name in stateVars)
		var_names.push(var_name);
	t.deepEqual(var_names.sort(), ['__proto__', 'a', 's']);
	const assocBack = formulaEvaluation.stateVars2assoc(stateVars);
	t.deepEqual(Object.getPrototypeOf(assocBack), Object.prototype);
	t.deepEqual(JSON.stringify(assocBack), '{"a":1,"__proto__":5,"s":"str"}');
	// an object value would become the prototype in a plain assignment
	const stateVarsWithObject = formulaEvaluation.assoc2stateVars(JSON.parse('{"__proto__":{"x":1}}'));
	const assocWithObject = formulaEvaluation.stateVars2assoc(stateVarsWithObject);
	t.deepEqual(Object.keys(assocWithObject), ['__proto__']);
	t.deepEqual(assocWithObject.x, undefined);
	t.deepEqual(JSON.stringify(assocWithObject), '{"__proto__":{"x":1}}');
});

const async = require('async');

// Strings in units are well-formed. These 4 functions could make a string with a lone surrogate out of well-formed ones.
const loneSurrogateCases = [
	["substring(trigger.data.s, 0, 2)", "a\ud83d"],
	["substring(trigger.data.s, 2)", "\ude00b"],
	["split(trigger.data.s, '')", ["a", "\ud83d", "\ude00", "b"]],
	["split(trigger.data.s, '', 2)", ["a", "\ud83d"]],
	["replace(trigger.data.s, '', '-')", "a-\ud83d-\ude00-b"],
	["json_parse(trigger.data.j)", "\ud800"],
	["json_parse(trigger.data.jo)", { a: [{ "\udc00": 1 }] }],
	["json_parse(trigger.data.jn)", "x\0y"],
	["json_parse(trigger.data.jnk)", { "k\0": [1] }],
];
const wellFormedCases = [
	["substring(trigger.data.s, 1, 2)", "\u{1F600}"],
	["substring(trigger.data.s, 3)", "b"],
	["split(trigger.data.s, '', 1)", ["a"]],
	["split(trigger.data.s, 'b')", ["a\u{1F600}", ""]],
	["split(trigger.data.s, trigger.data.e)", ["a", "b"]],
	["replace(trigger.data.s, trigger.data.e, '-')", "a-b"],
	["replace('ab', '', '-')", "a-b"],
	["json_parse(trigger.data.jw)", { a: ["\u{1F600}�"] }],
];
const surrogateTrigger = { data: { s: "a\u{1F600}b", e: "\u{1F600}", j: '"\\ud800"', jo: '{"a":[{"\\udc00":1}]}', jw: '{"a":["\\ud83d\\ude00\\ufffd"]}', jn: '"x\\u0000y"', jnk: '{"k\\u0000":[1]}' } };

function evalSurrogateCases(t, cases, check) {
	async.eachSeries(cases, ([formula, expected], cb) => {
		evalFormulaWithVars({ conn: null, formula, trigger: surrogateTrigger, locals: {}, stateVars: {}, objValidationState, bObjectResultAllowed: true, address: 'MXMEKGN37H5QO2AWHT7XRG6LHJVVTAWU' }, res => {
			check(formula, expected, res);
			cb();
		});
	}, () => t.end());
}

test.cb.serial('substring, split, replace and json_parse fail if the result would have lone surrogates or null chars', t => {
	evalSurrogateCases(t, loneSurrogateCases, (formula, expected, res) => t.deepEqual(res, null, formula));
});

test.cb.serial('substring, split, replace and json_parse with well-formed results', t => {
	evalSurrogateCases(t, wellFormedCases, (formula, expected, res) => t.deepEqual(res, expected, formula));
});

test.cb.serial('substring, split, replace and json_parse return lone surrogates and null chars before pemCurvesFixMci', t => {
	const restoreFixMci = constants.pemCurvesFixMci;
	constants.pemCurvesFixMci = 100000;
	evalSurrogateCases({ end: () => { constants.pemCurvesFixMci = restoreFixMci; t.end(); } }, loneSurrogateCases, (formula, expected, res) => t.deepEqual(res, expected, formula));
});
