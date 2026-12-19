const fs = require('fs');
const crypto = require('crypto');
const nearley = require("nearley");
var Decimal = require('decimal.js');
var constants = require('../constants');
var ValidationUtils = require("../validation_utils.js");
const grammar = require("./grammars/oscript.js");
const grammarPrePemFix = require("./grammars/oscript_pre_pem_fix.js");
const codec = require("./parse_result_codec.js");

// built once: constructing a Grammar from the compiled rules on every parse took longer than parsing a short formula
const grammars = {
	post: nearley.Grammar.fromCompiled(grammar),
	pre: nearley.Grammar.fromCompiled(grammarPrePemFix),
};

// Parse results of long formulas are also kept in the kv store: reviving a stored result is 30-50 times faster than parsing.
// The in-memory cache below holds only 100 formulas, and a trigger can make getter calls into more AAs than that.
// Shorter formulas are not stored, parsing them takes about as long as a read from disk.
const MIN_STORED_FORMULA_LENGTH = 300;
const STORE_PREFIX = 'pf\n'; // followed by version tag, \n, hash of the formula
const STORE_VERSIONS_KEY = 'pfv';
let parseStore = null;
let storeTags = null;

// A stored result is valid only for the exact code that produced it, so the key includes a hash of the compiled grammar and of everything else that shapes the tree.
// Any change in the grammar, even a consensus-neutral one, makes the old results unreachable.
function getStoreTag(grammar_file) {
	const versions = [
		codec.VERSION,
		require('nearley/package.json').version,
		require('decimal.js/package.json').version,
		JSON.stringify([Decimal.precision, Decimal.rounding, Decimal.maxE, Decimal.minE, Decimal.toExpNeg, Decimal.toExpPos]),
	];
	const hash = crypto.createHash("sha256");
	hash.update(versions.join('\n') + '\n', "utf8");
	hash.update(fs.readFileSync(require.resolve(grammar_file)));
	return hash.digest("base64").substring(0, 16);
}

// Called by full nodes with the kv store. Without it (light clients, tools that only validate formulas), only the in-memory cache is used.
function setParseStore(kvstore) {
	storeTags = { post: getStoreTag("./grammars/oscript.js"), pre: getStoreTag("./grammars/oscript_pre_pem_fix.js") };
	parseStore = kvstore;
	if (kvstore.isSecondary) // read-only
		return;
	const versions = storeTags.post + '\n' + storeTags.pre;
	if (kvstore.getSync(STORE_VERSIONS_KEY) === versions)
		return;
	// the code has changed: remove the results stored by the other versions
	const batch = kvstore.batch();
	kvstore.createKeyStream({ gte: STORE_PREFIX, lt: STORE_PREFIX + '~' })
		.on('data', key => {
			const tag = key.substring(STORE_PREFIX.length, key.indexOf('\n', STORE_PREFIX.length));
			if (tag !== storeTags.post && tag !== storeTags.pre)
				batch.del(key);
		})
		.on('end', () => {
			batch.put(STORE_VERSIONS_KEY, versions);
			batch.write(err => {
				if (err)
					console.log("failed to remove old stored parse results: " + err);
			});
		})
		.on('error', err => console.log("failed to list stored parse results: " + err));
}

function getStoreKey(formula, bPostPemCurvesFix) {
	// The hash must cover the exact string, i.e. its UTF-16 code units.
	// UTF-8 would replace every lone surrogate with U+FFFD, and different formulas would get the same key (a formula built at run time, e.g. with substring, can have lone surrogates).
	return STORE_PREFIX + (bPostPemCurvesFix ? storeTags.post : storeTags.pre) + '\n' + crypto.createHash("sha256").update(formula, "utf16le").digest("base64");
}

function readStoredResults(key, formula) {
	let stored;
	try {
		stored = parseStore.getSync(key);
		if (stored === undefined)
			return null;
		return [codec.decode(stored, formula)];
	}
	catch (e) {
		console.log("failed to read a stored parse result, will parse: " + e);
		return null;
	}
}

function storeResults(key, formula, results) {
	if (parseStore.isSecondary || results.length !== 1)
		return;
	try {
		// the codec throws if it finds anything it can't reproduce exactly, such formulas are just not stored
		parseStore.putSync(key, codec.encode(results[0], formula));
	}
	catch (e) {
		console.log("failed to store a parse result: " + e);
	}
}

var cacheLimit = 100;
// parse results differ between the grammars, so each has its own cache
let caches = {
	post: { formulas: [], results: new Map() },
	pre: { formulas: [], results: new Map() },
};

// Before pemCurvesFixMci, formulas must be parsed with the old grammar exactly as before the fix: old units get re-validated by new nodes.
// Throws if the formula can't be parsed.
function parseFormula(formula, bPostPemCurvesFix) {
	if (typeof formula !== 'string')
		throw Error("formula is not a string");
	let c = bPostPemCurvesFix ? caches.post : caches.pre;
	// a Map, not an object: the formula can be any string, e.g. constructor or __proto__
	const cached_results = c.results.get(formula);
	if (cached_results)
		return cached_results;
	const store_key = (parseStore && formula.length >= MIN_STORED_FORMULA_LENGTH) ? getStoreKey(formula, bPostPemCurvesFix) : null;
	let results = store_key ? readStoredResults(store_key, formula) : null;
	if (!results) {
		let parser = new nearley.Parser(bPostPemCurvesFix ? grammars.post : grammars.pre);
		parser.feed(formula);
		results = parser.results;
		if (store_key)
			storeResults(store_key, formula, results);
	}
	c.formulas.push(formula);
	c.results.set(formula, results);
	if (c.formulas.length > cacheLimit)
		c.results.delete(c.formulas.shift());
	return results;
}

// the precision is slightly less than that of IEEE754 double
// the range is slightly wider (9e308 is still ok here but Infinity in double) to make sure numeric data feeds can be safely read.  When written, overflowing datafeeds will be saved as strings only
Decimal.set({
	precision: 15, // double precision is 15.95 https://en.wikipedia.org/wiki/IEEE_754
	rounding: Decimal.ROUND_HALF_EVEN,
	maxE: 308, // double overflows between 1.7e308 and 1.8e308
	minE: -324, // double underflows between 2e-324 and 3e-324
	toExpNeg: -7, // default, same as for js number
	toExpPos: 21, // default, same as for js number
});

Decimal.isDecimal = obj => obj instanceof Decimal;

var objBaseAssetInfo = {
	cap: constants.TOTAL_WHITEBYTES,
	is_private: false,
	is_transferrable: true,
	auto_destroy: false,
	fixed_denominations: false,
	issued_by_definer_only: true,
	cosigned_by_definer: false,
	spender_attested: false,
	is_issued: true,
	exists: true,
	definer_address: 'MZ4GUQC7WUKZKKLGAS3H3FSDKLHI7HFO',
};

function isFiniteDecimal(val) {
	return (Decimal.isDecimal(val) && val.isFinite() && isFinite(val.toNumber()));
}

function toDoubleRange(val) {
	// check for underflow
	return (val.toNumber() === 0) ? new Decimal(0) : val;
}

function createDecimal(val) {
	return toDoubleRange(new Decimal(val).times(1));
}

// reduces precision to 15 digits to calculate the same result as Oscript would calculate
function toOscriptPrecision(num) {
	return (new Decimal(num).times(1)).toString();
}

function clearObject(obj) {
	Object.keys(obj).forEach(key => {
		delete obj[key];
	});
}

// copies source to target while preserving the target object reference
function assignObject(target, source) {
	clearObject(target);
	for (let key in source) {
		if (ValidationUtils.hasOwnProperty(source, key))
			assignField(target, key, source[key]);
	}
}

function assignField(obj, field, value) {
	Object.defineProperty(obj, field, {
		value: value,
		writable: true,
		configurable: true,
		enumerable: true
	});
}

function isValidValue(val){
	return (typeof val === 'string' || typeof val === 'boolean' || isFiniteDecimal(val));
}

function getFormula(str, bOptionalBraces) {
	if (bOptionalBraces)
		throw Error("braces cannot be optional");
	if (typeof str !== 'string')
		return null;
	if (str[0] === '{' && str[str.length - 1] === '}')
		return str.slice(1, -1);
	else if (bOptionalBraces)
		return str;
	else
		return null;
}

function hasCases(value) {
	return (typeof value === 'object' && Object.keys(value).length === 1 && ValidationUtils.isNonemptyArray(value.cases));
}

function replaceNulls(obj) {
	if (typeof obj !== 'object')
		return obj;
	if (obj === null)
		return false;
	if (Array.isArray(obj)) {
		for (let i = 0; i < obj.length; i++)
			obj[i] = replaceNulls(obj[i]);
	}
	else {
		for (let key in obj)
			obj[key] = replaceNulls(obj[key]);
	}
	return obj;
}

function fixFormula(formula, address) {
	if (constants.bTestnet && ['IUSWVQLBVRCXJ3W23JUQG5NNVJ3K4BJY', 'VACU4WDHOXCKXVEQ4K2XPBCZC2IA56LC', 'ZQ6WCTPB5LD7EDXSMNJSNUGSR7RN2AC4', '3OTPW4ISZW5DSBBL5EQJTNBBFM2OZGX4', '33RCDV6X3ABU6DCGLXIY3UZMGOWPX7SL', 'BSWZQ2YNCVGJEL7YZSL4RCFLIYUVNUTP', 'SLNCJI6SDRUGAHZ3POPCWBZQ6IE67DNI', 'XENBF353CYD6NEGKXNWRZSE34VKPIFFS', 'MCSSUWCHGTQUWGZKZZAHMUVBNPSTDX5C'].indexOf(address) >= 0)
		return formula.replace('elsevar', 'else var').replace('elseresponse', 'else response').replace('elsebounce', 'else bounce');
	else
		return formula;
}

exports.parseFormula = parseFormula;
exports.setParseStore = setParseStore;

exports.Decimal = Decimal;
exports.objBaseAssetInfo = objBaseAssetInfo;

exports.isFiniteDecimal = isFiniteDecimal;
exports.toDoubleRange = toDoubleRange;
exports.createDecimal = createDecimal;
exports.toOscriptPrecision = toOscriptPrecision;
exports.isValidValue = isValidValue;
exports.assignObject = assignObject;
exports.assignField = assignField;

exports.getFormula = getFormula;
exports.hasCases = hasCases;
exports.replaceNulls = replaceNulls;

exports.fixFormula = fixFormula;
