/*jslint node: true */
"use strict";
// Flat, non-recursive storage format for parse results, used to keep them in the kv store (see parseFormula).
//
// The tree is written in post-order as one flat JSON array (a program for a stack machine), so neither JSON.parse nor
// the reviver recurses: tree depth costs heap, never call stack.
//
//   NULL | TRUE | FALSE
//   STR, string
//   NUM, number                         (a JS number primitive; Decimals are separate)
//   DEC, string, meta...                (Decimal as its exact valueOf() string)
//   ARR, n, hasContext, meta...         (pops the context if any, then n children)
//   OBJ, n, key1..keyn                  (pops n values)
//
// meta = locKind + 4 * lineKind, followed by the numbers that kind needs:
//   locKind  0: no source_location
//            1: the same location object as an earlier node; followed by how many locations back
//            2: new location; followed by offset - previous new location's offset, and length. line and col are derived from the formula text
//            3: new location that can't be derived; followed by offset, length, line, col
//   lineKind 0: no line property   1: line equals the location's line   2: followed by the line
//
// The encoder fails closed: anything it does not know how to reproduce exactly throws, and the caller must then not store the formula.

const Decimal = require('decimal.js');

const NULL = 0, TRUE = 1, FALSE = 2, STR = 3, NUM = 4, DEC = 5, ARR = 6, OBJ = 7;
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function getLineStarts(text) {
	const lineStarts = [0];
	for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1))
		lineStarts.push(i + 1);
	return lineStarts;
}

// index of the line that contains the offset
function findLine(lineStarts, offset) {
	let lo = 0, hi = lineStarts.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (lineStarts[mid] <= offset)
			lo = mid;
		else
			hi = mid - 1;
	}
	return lo;
}

function isDataProp(o, k, enumerable, writable, configurable) {
	const d = Object.getOwnPropertyDescriptor(o, k);
	return d && !d.get && !d.set && d.enumerable === enumerable && d.writable === writable && d.configurable === configurable;
}

const isIndex = n => Number.isInteger(n) && n >= 0;

function encode(root, text) {
	const out = [];
	const locationIds = new Map();
	const lineStarts = getLineStarts(text);
	let prevOffset = 0;

	function fail(what) {
		throw Error("cannot store parse result: " + what);
	}

	// string-keyed own property names, after checking that symbol-keyed ones (the parser's depth markers) are hidden
	function ownNames(v) {
		const keys = Reflect.ownKeys(v);
		const names = [];
		for (const k of keys) {
			if (typeof k === 'symbol') {
				if (Object.getOwnPropertyDescriptor(v, k).enumerable)
					fail("enumerable symbol property");
			}
			else
				names.push(k);
		}
		return names;
	}

	function pushMeta(v) {
		const bLoc = hasOwn(v, 'source_location'), bLine = hasOwn(v, 'line');
		let s;
		let locKind = 0, lineKind = 0;
		const nums = [];
		if (bLoc) {
			s = v.source_location;
			if (!isDataProp(v, 'source_location', false, false, false))
				fail("unexpected source_location descriptor");
			const id = locationIds.get(s);
			if (id !== undefined) {
				locKind = 1;
				nums.push(locationIds.size - id);
			}
			else {
				if (!s || Object.getPrototypeOf(s) !== Object.prototype)
					fail("bad source_location");
				const names = ownNames(s);
				if (names.length !== 4 || names[0] !== 'line' || names[1] !== 'col' || names[2] !== 'offset' || names[3] !== 'length')
					fail("unexpected source_location keys " + names);
				for (const k of names)
					if (!isIndex(s[k]) || !isDataProp(s, k, true, true, true))
						fail("bad source_location." + k);
				const line = findLine(lineStarts, s.offset);
				if (s.offset <= text.length && s.line === line + 1 && s.col === s.offset - lineStarts[line] + 1) {
					locKind = 2;
					nums.push(s.offset - prevOffset, s.length);
				}
				else {
					locKind = 3;
					nums.push(s.offset, s.length, s.line, s.col);
				}
				prevOffset = s.offset;
				locationIds.set(s, locationIds.size);
			}
		}
		if (bLine) {
			if (!isIndex(v.line) || !isDataProp(v, 'line', true, true, true))
				fail("bad line");
			if (bLoc && v.line === s.line)
				lineKind = 1;
			else {
				lineKind = 2;
				nums.push(v.line);
			}
		}
		out.push(locKind + 4 * lineKind);
		for (const n of nums)
			out.push(n);
	}

	// pairs of (value, whether its children are already written)
	const stack = [root, false];
	while (stack.length > 0) {
		const bChildrenDone = stack.pop();
		const v = stack.pop();
		if (v === null) {
			out.push(NULL);
			continue;
		}
		switch (typeof v) {
			case 'string':
				out.push(STR, v);
				continue;
			case 'boolean':
				out.push(v ? TRUE : FALSE);
				continue;
			case 'number':
				if (!Number.isFinite(v) || Object.is(v, -0))
					fail("number " + v);
				out.push(NUM, v);
				continue;
			case 'object':
				break;
			default:
				fail(typeof v);
		}
		const proto = Object.getPrototypeOf(v);
		if (proto === Decimal.prototype) {
			const names = ownNames(v);
			// decimal.js gives every instance its own constructor property
			const expected = 4 + (hasOwn(v, 'line') ? 1 : 0) + (hasOwn(v, 'source_location') ? 1 : 0);
			if (names.length !== expected || names[0] !== 'constructor' || v.constructor !== Decimal || names[1] !== 's' || names[2] !== 'e' || names[3] !== 'd')
				fail("unexpected Decimal keys " + names);
			const str = v.valueOf();
			const copy = new Decimal(str);
			const bSameDigits = copy.d === v.d || (copy.d && v.d && copy.d.length === v.d.length && copy.d.every((x, i) => x === v.d[i]));
			if (!Object.is(copy.s, v.s) || !Object.is(copy.e, v.e) || !bSameDigits)
				fail("Decimal " + str + " does not round-trip");
			out.push(DEC, str);
			pushMeta(v);
		}
		else if (proto === Array.prototype) {
			const n = v.length;
			const bContext = hasOwn(v, 'context');
			if (!bChildrenDone) {
				const names = ownNames(v);
				// indices, length, and nothing but line, source_location and context: this also excludes holes
				const expected = n + 1 + (hasOwn(v, 'line') ? 1 : 0) + (hasOwn(v, 'source_location') ? 1 : 0) + (bContext ? 1 : 0);
				if (names.length !== expected)
					fail("unexpected array keys");
				if (bContext && !isDataProp(v, 'context', true, true, true))
					fail("bad context");
				stack.push(v, true);
				if (bContext)
					stack.push(v.context, false);
				for (let i = n - 1; i >= 0; i--)
					stack.push(v[i], false);
				continue;
			}
			out.push(ARR, n, bContext ? 1 : 0);
			pushMeta(v);
		}
		else if (proto === Object.prototype) {
			const keys = Object.keys(v);
			if (!bChildrenDone) {
				if (ownNames(v).length !== keys.length)
					fail("hidden object property");
				for (const k of keys)
					if (k === '__proto__' || !isDataProp(v, k, true, true, true))
						fail("bad object key " + k);
				stack.push(v, true);
				for (let i = keys.length - 1; i >= 0; i--)
					stack.push(v[keys[i]], false);
				continue;
			}
			out.push(OBJ, keys.length);
			for (const k of keys)
				out.push(k);
		}
		else
			fail("unknown object type");
	}
	return JSON.stringify(out);
}

function decode(json, text) {
	const a = JSON.parse(json);
	const len = a.length;
	const stack = [];
	const locations = [];
	let lineStarts = null;
	let prevOffset = 0;
	let i = 0;

	function applyMeta(node) {
		const meta = a[i++];
		const locKind = meta & 3, lineKind = meta >> 2;
		let s;
		if (locKind === 1)
			s = locations[locations.length - a[i++]];
		else if (locKind === 2) {
			const offset = prevOffset + a[i++];
			const length = a[i++];
			if (!lineStarts)
				lineStarts = getLineStarts(text);
			const line = findLine(lineStarts, offset);
			s = { line: line + 1, col: offset - lineStarts[line] + 1, offset: offset, length: length };
			prevOffset = offset;
			locations.push(s);
		}
		else if (locKind === 3) {
			const offset = a[i++], length = a[i++], line = a[i++], col = a[i++];
			s = { line: line, col: col, offset: offset, length: length };
			prevOffset = offset;
			locations.push(s);
		}
		if (lineKind === 1)
			node.line = s.line;
		else if (lineKind === 2)
			node.line = a[i++];
		if (s)
			Object.defineProperty(node, 'source_location', { value: s });
	}

	while (i < len) {
		switch (a[i++]) {
			case NULL:
				stack.push(null);
				break;
			case TRUE:
				stack.push(true);
				break;
			case FALSE:
				stack.push(false);
				break;
			case STR:
			case NUM:
				stack.push(a[i++]);
				break;
			case DEC: {
				const d = new Decimal(a[i++]);
				applyMeta(d);
				stack.push(d);
				break;
			}
			case ARR: {
				const n = a[i++];
				const bContext = a[i++];
				const context = bContext ? stack.pop() : undefined;
				if (stack.length < n)
					throw Error("corrupt stored parse result");
				const arr = n > 0 ? stack.splice(stack.length - n, n) : [];
				applyMeta(arr);
				if (bContext)
					arr.context = context;
				stack.push(arr);
				break;
			}
			case OBJ: {
				const n = a[i++];
				if (stack.length < n)
					throw Error("corrupt stored parse result");
				const obj = {};
				const base = stack.length - n;
				for (let j = 0; j < n; j++)
					obj[a[i++]] = stack[base + j];
				stack.length = base;
				stack.push(obj);
				break;
			}
			default:
				throw Error("corrupt stored parse result");
		}
	}
	if (stack.length !== 1 || i !== len)
		throw Error("corrupt stored parse result");
	return stack[0];
}

// must be changed whenever the format changes, stored results of other versions are discarded
const VERSION = 2; // 2: the store key became a hash of the exact string, the results stored under UTF-8 hashes had to be dropped

module.exports = { encode, decode, VERSION };
