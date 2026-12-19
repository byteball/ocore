const test = require('ava');
const crypto = require('crypto');
const merkle = require('../merkle.js');

function getRandomString(){
	return crypto.randomBytes(12).toString("base64");
}

function hash(str){
	return crypto.createHash("sha256").update(str, "utf8").digest("base64");
}

test.after.always(t => {
	console.log('***** merkle.test done');
});

test('proofs', t => {
	for (var len = 1; len < 100; len++) {
		var arrElements = [];
		for (var i = 0; i < len; i++)
			arrElements.push(getRandomString());
		for (var i = 0; i < len; i++) {
			var proof = merkle.getMerkleProof(arrElements, i);
			var serialized_proof = merkle.serializeMerkleProof(proof);
			proof = merkle.deserializeMerkleProof(serialized_proof);
			var res = merkle.verifyMerkleProof(arrElements[i], proof);
			if (!res)
				throw Error("proof failed len="+len+", i="+i);
		}
	}
	t.true(true);
});

test('root', t => {
	var arrElements = [getRandomString(), getRandomString()];
	var root = hash(hash(arrElements[0]) + hash(arrElements[1]));
	if (root !== merkle.getMerkleRoot(arrElements))
		throw Error("2-element root failed");
	arrElements.push(getRandomString());
	var root = hash( hash( hash(arrElements[0]) + hash(arrElements[1]) ) + hash( hash(arrElements[2]) + hash(arrElements[2]) ) );
	if (root !== merkle.getMerkleRoot(arrElements))
		throw Error("3-element root failed");
	t.true(true);
});

test('every generated proof is canonical', t => {
	for (let len = 1; len < 100; len++) {
		const arrElements = [];
		for (let i = 0; i < len; i++)
			arrElements.push(getRandomString());
		for (let i = 0; i < len; i++) {
			const proof = merkle.deserializeMerkleProof(merkle.serializeMerkleProof(merkle.getMerkleProof(arrElements, i)));
			if (!merkle.verifyMerkleProof(arrElements[i], proof, true))
				throw Error("canonical proof failed len=" + len + ", i=" + i);
		}
	}
	t.pass();
});

test('only one index is accepted for a canonical proof', t => {
	for (let len = 1; len <= 17; len++) {
		const arrElements = [];
		for (let i = 0; i < len; i++)
			arrElements.push(getRandomString());
		for (let i = 0; i < len; i++) {
			const proof = merkle.deserializeMerkleProof(merkle.serializeMerkleProof(merkle.getMerkleProof(arrElements, i)));
			const arrAcceptedIndexes = [];
			for (let index = 0; index < Math.pow(2, proof.siblings.length) + 3; index++)
				if (merkle.verifyMerkleProof(arrElements[i], Object.assign({}, proof, { index: index.toString() }), true))
					arrAcceptedIndexes.push(index);
			t.deepEqual(arrAcceptedIndexes, [i], "len=" + len + ", i=" + i);
		}
	}
});

test('other spellings of the index are accepted only when the proof is not required to be canonical', t => {
	const arrElements = ['a', 'b', 'c', 'd', 'e'];
	const getProofWithIndex = (i, index, arrSet = arrElements) => {
		const serialized_proof = merkle.serializeMerkleProof(merkle.getMerkleProof(arrSet, i));
		return merkle.deserializeMerkleProof(index + serialized_proof.substr(serialized_proof.indexOf('-')));
	};
	// the proof of 'c' at index 2 has 3 siblings
	['02', '2.0', '0x2', '+2', ' 2', '2 ', '2e0', '10', '1026'].forEach(index => {
		t.true(merkle.verifyMerkleProof('c', getProofWithIndex(2, index)), index);
		t.false(merkle.verifyMerkleProof('c', getProofWithIndex(2, index), true), index);
	});
	// the proof of 'd' at index 3, the last one of 4: anything that is not a number is odd on all levels
	const arr4Elements = ['a', 'b', 'c', 'd'];
	['abc', 'NaN', 'Infinity', '3.9', '7'].forEach(index => {
		t.true(merkle.verifyMerkleProof('d', getProofWithIndex(3, index, arr4Elements)), index);
		t.false(merkle.verifyMerkleProof('d', getProofWithIndex(3, index, arr4Elements), true), index);
	});
	// empty index is 0
	t.true(merkle.verifyMerkleProof('a', getProofWithIndex(0, '')));
	t.false(merkle.verifyMerkleProof('a', getProofWithIndex(0, ''), true));
	// 'e' at index 4 is the last one in an odd row and is paired with itself, it would be accepted at index 5 too
	t.true(merkle.verifyMerkleProof('e', getProofWithIndex(4, '5')));
	t.false(merkle.verifyMerkleProof('e', getProofWithIndex(4, '5'), true));
	t.true(merkle.verifyMerkleProof('e', getProofWithIndex(4, '4'), true));
	// a numeric index, as in a proof that was not deserialized, is not canonical
	t.false(merkle.verifyMerkleProof('c', Object.assign(merkle.getMerkleProof(arrElements, 2)), true));
});
