const shell = require('child_process').execSync;
const path = require('path');
const util = require('util');

const desktop_app = require('../desktop_app.js');
const dst_dir = __dirname + '/.testdata-' + path.basename(__filename);
desktop_app.getAppDataDir = function () { return dst_dir; };

// cleanup, if last time failed
shell('rm -rf ' + dst_dir);

const test = require('ava');
const kvstore = require('../kvstore.js');
const formulaCommon = require('../formula/common.js');
const codec = require('../formula/parse_result_codec.js');
const parseFormula = formulaCommon.parseFormula;

formulaCommon.setParseStore(kvstore);

test.after.always.cb(t => {
	kvstore.close(() => {
		shell('rm -rf ' + dst_dir);
		t.end();
	});
});

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function readStoredKeys() {
	return new Promise((resolve, reject) => {
		const keys = [];
		kvstore.createKeyStream({ gte: 'pf\n', lt: 'pf\n~' })
			.on('data', key => keys.push(key))
			.on('end', () => resolve(keys))
			.on('error', reject);
	});
}

let count_evictions = 0;
// the in-memory cache holds 100 formulas per grammar
function evictFromMemory(bPostPemCurvesFix) {
	for (let i = 0; i < 100; i++)
		parseFormula('$evict' + (count_evictions++) + ' = 1;', bPostPemCurvesFix);
}

// also compares what deepEqual doesn't see: locations and their sharing between nodes
function compareTrees(t, a, b) {
	t.true(util.isDeepStrictEqual(a, b));
	const stack = [[a, b]];
	let count_locations = 0;
	while (stack.length) {
		const [x, y] = stack.pop();
		if (!x || typeof x !== 'object')
			continue;
		t.is(Object.getPrototypeOf(x), Object.getPrototypeOf(y));
		const dx = Object.getOwnPropertyDescriptor(x, 'source_location');
		const dy = Object.getOwnPropertyDescriptor(y, 'source_location');
		t.is(!!dx, !!dy);
		if (dx) {
			count_locations++;
			t.deepEqual(dx.value, dy.value);
			t.false(dy.enumerable);
			if (Array.isArray(x) && x[0] && typeof x[0] === 'object')
				t.is(x.source_location === x[0].source_location, y.source_location === y[0].source_location);
		}
		if (x.constructor && x.constructor.isDecimal && x.constructor.isDecimal(x))
			continue;
		for (const k of Object.keys(x))
			stack.push([x[k], y[k]]);
	}
	return count_locations;
}

function getLongFormula(id) {
	let formula = `
		$id = '${id}';
		$f = ($x, $y) => {
			if ($x > 1.5e-7 AND $y != 'none')
				return {a: [$x, $y, -0.25], b: var['name_' || $y] otherwise 0};
			$z = data_feed[[oracles=this_address, feed_name='f', ifnone=false]] ? $x ^ 2 : $y;
			$z + 1
		};
	`;
	for (let i = 0; i < 30; i++)
		formula += `\t$v${i} = $f(${i}, 'abc') || trigger.data.k${i};\n`;
	return formula;
}

[true, false].forEach(bPostPemCurvesFix => {
	const name = bPostPemCurvesFix ? 'new' : 'old';

	test.serial('a long formula is stored and revived identical, ' + name + ' grammar', async t => {
		const formula = getLongFormula('identical ' + name);
		t.true(formula.length >= 500);
		const keysBefore = await readStoredKeys();
		const parsed = parseFormula(formula, bPostPemCurvesFix);
		t.is(parsed.length, 1);
		const keysAfter = await readStoredKeys();
		t.is(keysAfter.length, keysBefore.length + 1);

		evictFromMemory(bPostPemCurvesFix);
		const revived = parseFormula(formula, bPostPemCurvesFix);
		t.not(revived, parsed);
		t.is(revived.length, 1);
		t.true(compareTrees(t, parsed[0], revived[0]) > 100);
		t.is(parseFormula(formula, bPostPemCurvesFix), revived); // from memory now
	});

	test.serial('the stored result is the one that is used, ' + name + ' grammar', async t => {
		const formula = getLongFormula('used ' + name);
		const keysBefore = await readStoredKeys();
		parseFormula(formula, bPostPemCurvesFix);
		const key = (await readStoredKeys()).find(k => !keysBefore.includes(k));
		t.truthy(key);
		kvstore.putSync(key, codec.encode(['marker'], formula));
		evictFromMemory(bPostPemCurvesFix);
		t.deepEqual(parseFormula(formula, bPostPemCurvesFix), [['marker']]);
	});

	test.serial('a corrupt stored result is ignored, ' + name + ' grammar', async t => {
		const formula = getLongFormula('corrupt ' + name);
		const keysBefore = await readStoredKeys();
		const parsed = parseFormula(formula, bPostPemCurvesFix);
		const key = (await readStoredKeys()).find(k => !keysBefore.includes(k));
		for (const garbage of ['', 'garbage', '[6,5,0,0]', '[3]', '[99]', '{}']) {
			kvstore.putSync(key, garbage);
			evictFromMemory(bPostPemCurvesFix);
			const reparsed = parseFormula(formula, bPostPemCurvesFix);
			compareTrees(t, parsed[0], reparsed[0]);
		}
	});
});

test.serial('the grammars do not share stored results', async t => {
	const formula = getLongFormula('both grammars');
	const keysBefore = await readStoredKeys();
	parseFormula(formula, true);
	parseFormula(formula, false);
	t.is((await readStoredKeys()).length, keysBefore.length + 2);
});

test.serial('short formulas and unparsable formulas are not stored', async t => {
	const keysBefore = await readStoredKeys();
	parseFormula("$x = 1; $y = 'short';", true);
	t.throws(() => parseFormula(getLongFormula('bad') + ' ??? ', true));
	t.deepEqual(await readStoredKeys(), keysBefore);
});

test.serial('results stored by other versions of the code are removed', async t => {
	const formula = getLongFormula('versions');
	parseFormula(formula, true);
	const keysBefore = await readStoredKeys();
	const versions = kvstore.getSync('pfv');
	t.truthy(versions);
	const old_key = 'pf\nOLDVERSIONTAG000\nabcdef';
	kvstore.putSync(old_key, '[0]');
	kvstore.putSync('pfv', 'OLDVERSIONTAG000\nOLDVERSIONTAG001');
	t.true((await readStoredKeys()).includes(old_key));

	formulaCommon.setParseStore(kvstore);
	for (let i = 0; i < 50 && kvstore.getSync('pfv') !== versions; i++)
		await wait(100);
	t.is(kvstore.getSync('pfv'), versions);
	t.deepEqual(await readStoredKeys(), keysBefore);
});
