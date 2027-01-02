/*jslint node: true */
"use strict";
var ecdsa = require('secp256k1');
var ValidationUtils = require('./validation_utils.js');
var crypto = require('crypto');
const { isStackOverflow } = require('./string_utils.js');

// Full AlgorithmIdentifier for secp256k1: OID ecPublicKey (06 07 ...) + OID secp256k1 (06 05 2b8104000a).
// Checked at the correct structural position in the DER to avoid false matches against key material.
var SECP256K1_ALG_ID = Buffer.from('06072a8648ce3d020106052b8104000a', 'hex');

// BoringSSL (Electron) rejects shorter RSA keys while OpenSSL accepts them
const MIN_RSA_MODULUS_BITS = 512;

function sign(hash, priv_key){
	var res = ecdsa.ecdsaSign(hash, priv_key);
	return Buffer.from(res.signature).toString("base64");
};

function verify(hash, b64_sig, b64_pub_key){
	try{
		var signature = Buffer.from(b64_sig, "base64"); // 64 bytes (32+32)
		return ecdsa.ecdsaVerify(signature, hash, Buffer.from(b64_pub_key, "base64"));
	}
	catch(e){
		if (isStackOverflow(e)) // depends on the node, must not become a result, let the caller decide
			throw e;
		console.log('signature verification exception: '+e.toString());
		return false;
	}
};

function verifyMessageWithPemPubKey(message, signature, pem_key, bPostPemCurvesFix) {
	var contentB64 = pem_key
		.replace("-----BEGIN PUBLIC KEY-----", "")
		.replace("-----END PUBLIC KEY-----", "")
		.replace(/\s/g, "");
	var der = Buffer.from(contentB64, 'base64');
	var algIdStart = der[1] <= 0x7F ? 4 : der[1] === 0x81 ? 5 : der[1] === 0x82 ? 6 : -1;
	if (algIdStart >= 0 && der.slice(algIdStart, algIdStart + SECP256K1_ALG_ID.length).equals(SECP256K1_ALG_ID)
			&& bPostPemCurvesFix)
		return verifyMessageWithSecp256k1PemPubKey(message, signature, der);

	var verify = crypto.createVerify('SHA256');
	verify.update(message);
	verify.end();
	var encoding = ValidationUtils.isValidHexadecimal(signature) ? 'hex' : 'base64';
	try {
		return verify.verify({key: pem_key}, signature, encoding);
	} catch(e) {
		if (isStackOverflow(e)) // depends on the node, must not become a result, let the caller decide
			throw e;
		console.log("exception when verifying with pem key: " + e);
		return false;
	}
}

function verifyMessageWithSecp256k1PemPubKey(message, signature, der) {
	try {
		// Locate the BIT STRING for an uncompressed public key: 03 42 00 04 <32 X> <32 Y>
		var bitStringIdx = der.indexOf(Buffer.from([0x03, 0x42, 0x00]));
		if (bitStringIdx === -1) return false;
		var pubkey = der.slice(bitStringIdx + 3, bitStringIdx + 68); // 65 bytes: 04 + 32 + 32
		if (pubkey.length !== 65 || pubkey[0] !== 0x04) return false;

		var encoding = ValidationUtils.isValidHexadecimal(signature) ? 'hex' : 'base64';
		var sigBytes = Buffer.from(signature, encoding);
		var rawCompact = sigBytes.length === 64 ? sigBytes : Buffer.from(ecdsa.signatureImport(sigBytes));
		var compactSig = Buffer.from(ecdsa.signatureNormalize(rawCompact));

		var msgBuf = Buffer.isBuffer(message) ? message : Buffer.from(message);
		var hash = crypto.createHash('sha256').update(msgBuf).digest();
		return ecdsa.ecdsaVerify(compactSig, hash, pubkey);
	} catch(e) {
		if (isStackOverflow(e)) // depends on the node, must not become a result, let the caller decide
			throw e;
		console.log('secp256k1 pem verify exception: ' + e);
		return false;
	}
}

function signMessageWithEcPemPrivKey(message, encoding, pem_key) {
	//we fix pem key formatting
	var contentAloneB64 = pem_key.replace("-----BEGIN EC PRIVATE KEY-----", "").replace("-----END EC PRIVATE KEY-----", ""); 
	contentAloneB64 = contentAloneB64.replace(/\s/g, "");
	pem_key =	"-----BEGIN EC PRIVATE KEY-----" + "\n";
	pem_key += contentAloneB64+"\n";
	pem_key += "-----END EC PRIVATE KEY-----";
	return signMessage(message, encoding, pem_key);
}

function vrfGenerate(seed, privkey){
	return signMessageWithRsaPemPrivKey(seed, 'hex', privkey);
}


function signMessageWithRsaPemPrivKey(message, encoding, pem_key) {
	if (pem_key.includes("-----BEGIN RSA PRIVATE KEY-----")) {
		//we fix pem key formatting
		var contentAloneB64 = pem_key.replace("-----BEGIN RSA PRIVATE KEY-----", "").replace("-----END RSA PRIVATE KEY-----", "");
		contentAloneB64 = contentAloneB64.replace(/\s/g, "");
		pem_key = "-----BEGIN RSA PRIVATE KEY-----" + "\n";
		pem_key += contentAloneB64 + "\n";
		pem_key += "-----END RSA PRIVATE KEY-----";
	}
	return signMessage(message, encoding, pem_key);
}

function signMessage(message, encoding, pem_key){
	if (!encoding)
		encoding = 'base64'
	var sign = crypto.createSign('SHA256');
	sign.update(message);
	sign.end();
	try {
		return sign.sign(pem_key, encoding);
	} catch(e1) {
		try {
			return sign.sign({key: pem_key}, encoding);
		} catch(e2) {
			console.log("exception when signing with pem key: " + e1 + " " + e2);
			return null;
		}
	}
}

function validateAndFormatPemPubKey(pem_key, algo, handle, bPostPemCurvesFix) {

	if (!ValidationUtils.isNonemptyString(pem_key))
		return handle("pem key should be a non empty string");

	//we remove header and footer if present
	var contentAloneB64 = pem_key.replace("-----BEGIN PUBLIC KEY-----", "").replace("-----END PUBLIC KEY-----", ""); 
	
	//we remove space, tab space or carriage returns
	contentAloneB64 = contentAloneB64.replace(/\s/g, "");

	if (contentAloneB64.length > 736) // largest is RSA 4096 bits
		return handle("pem content is too large");

	if (!ValidationUtils.isValidBase64(contentAloneB64))
		return handle("not valid base64 encoding" + contentAloneB64);

	var contentAloneBuffer = Buffer.from(contentAloneB64, 'base64');

	if (contentAloneBuffer[0] != 0x30)
		return handle("pem key doesn't start with a sequence");

//we determine start and length of algo/curve identifiers
	if (contentAloneBuffer[1] <= 0x7F){
		if (contentAloneBuffer[2] != 0x30)
			return handle("pem key doesn't have a second sequence");
		var identifiersStart = 4;
		var identifiersLength = contentAloneBuffer[3];
	} else if (contentAloneBuffer[1] == 0x81){
		if (contentAloneBuffer[3] != 0x30) 
			return handle("pem key doesn't have a second sequence");
		var identifiersStart = 5;
		var identifiersLength = contentAloneBuffer[4];
	} else if (contentAloneBuffer[1] == 0x82){
		if (contentAloneBuffer[4] != 0x30) 
			return handle("pem key doesn't have a second sequence");
		var identifiersStart = 6;
		var identifiersLength = contentAloneBuffer[5];
	} else {
		return handle("wrong length tag");
	}

	//we decode the length of identifiers
	if (identifiersLength != 13 && identifiersLength != 16 && identifiersLength != 19 && identifiersLength != 20)
		return handle("wrong identifiers length" + identifiersLength);

	//we isolate the identifiers
	var contentAloneHex = contentAloneBuffer.toString('hex')
	var typeIdentifiersHex = contentAloneHex.slice(identifiersStart * 2, identifiersStart *2 + identifiersLength *2);

	if (!objSupportedPemTypes[typeIdentifiersHex])
		return handle("unsupported algo or curve in pem key");

	if (bPostPemCurvesFix && !objSafePemTypes.has(typeIdentifiersHex))
		return handle("unsupported curve after pem curves fix MCI");

	if (algo != "any"){
		if (algo == "ECDSA" && objSupportedPemTypes[typeIdentifiersHex].algo != "ECDSA")
			return handle("PEM key is not ECDSA type");
		if (algo == "RSA" && objSupportedPemTypes[typeIdentifiersHex].algo != "RSA")
			return handle("PEM key is not RSA type");
	}

	if (objSupportedPemTypes[typeIdentifiersHex].algo == "ECDSA" && objSupportedPemTypes[typeIdentifiersHex].hex_pub_key_length != (contentAloneHex.length - identifiersStart * 2 - identifiersLength *2 - 8))
		return handle("wrong key length");

	if (bPostPemCurvesFix && objSupportedPemTypes[typeIdentifiersHex].algo == "RSA" && !hasRsaExponent65537(contentAloneBuffer, identifiersStart + identifiersLength))
		return handle("RSA public exponent must be 65537");

	if (bPostPemCurvesFix) {
		const keyStart = identifiersStart + identifiersLength;
		let publicKey;
		if (objSupportedPemTypes[typeIdentifiersHex].algo == "RSA") {
			var modulus = readRsaModulus(contentAloneBuffer, keyStart);
			if (getBitLength(modulus) < MIN_RSA_MODULUS_BITS)
				return handle("RSA modulus is too short");
			// BoringSSL (Electron) fails to parse a key with an even modulus while OpenSSL parses it
			if (!(modulus[modulus.length - 1] & 1))
				return handle("RSA modulus is even");
			if (modulus[0] & 0x80)
				modulus = Buffer.concat([Buffer.from([0x00]), modulus]);
			publicKey = derTlv(0x30, Buffer.concat([derTlv(0x02, modulus), Buffer.from([0x02, 0x03, 0x01, 0x00, 0x01])]));
		}
		else
			publicKey = Buffer.concat([Buffer.from([0x04]), contentAloneBuffer.slice(keyStart + 4)]); // uncompressed point X||Y
		const canonicalBuffer = derTlv(0x30, Buffer.concat([
			derTlv(0x30, contentAloneBuffer.slice(identifiersStart, keyStart)),
			derTlv(0x03, Buffer.concat([Buffer.from([0x00]), publicKey]))
		]));
		// OpenSSL (node) and BoringSSL (Electron) disagree on some non-canonical encodings
		if (!canonicalBuffer.equals(contentAloneBuffer))
			return handle("pem key is not in canonical DER encoding");
	}

	//we add back header and footer
	pem_key =	"-----BEGIN PUBLIC KEY-----" + "\n";
	pem_key += contentAloneB64+"\n";
	pem_key += "-----END PUBLIC KEY-----";
	return handle(null,pem_key);
}

// Reads a DER length at buf[pos]; returns {len, next} or null.
function readDerLength(buf, pos) {
	if (pos >= buf.length)
		return null;
	var b = buf[pos];
	if (b <= 0x7F)
		return { len: b, next: pos + 1 };
	var n = b & 0x7F;
	if (n < 1 || n > 2 || pos + 1 + n > buf.length)
		return null;
	var len = n === 1 ? buf[pos + 1] : buf.readUInt16BE(pos + 1);
	return { len: len, next: pos + 1 + n };
}

function derTlv(tag, content) {
	const len = content.length;
	const header = len < 0x80 ? [tag, len] : len < 0x100 ? [tag, 0x81, len] : [tag, 0x82, len >> 8, len & 0xFF];
	return Buffer.concat([Buffer.from(header), content]);
}

function getBitLength(buf) {
	return buf.length ? (buf.length - 1) * 8 + 32 - Math.clz32(buf[0]) : 0;
}

// Modulus without leading zeros; the structure at pos must have passed hasRsaExponent65537.
function readRsaModulus(der, pos) {
	let l = readDerLength(der, pos + 1); // BIT STRING
	l = readDerLength(der, l.next + 2); // SEQUENCE after the unused bits byte
	l = readDerLength(der, l.next + 1); // INTEGER
	let start = l.next;
	const end = l.next + l.len;
	while (start < end && der[start] === 0x00)
		start++;
	return der.slice(start, end);
}

// Expects DER at pos: BIT STRING { 00, SEQUENCE { INTEGER n, INTEGER e } } and checks e == 65537 (canonical encoding).
function hasRsaExponent65537(der, pos) {
	if (der[pos] !== 0x03)
		return false;
	var l = readDerLength(der, pos + 1);
	if (!l || der[l.next] !== 0x00 || l.next + l.len !== der.length)
		return false;
	pos = l.next + 1;
	if (der[pos] !== 0x30)
		return false;
	l = readDerLength(der, pos + 1);
	if (!l || l.next + l.len !== der.length)
		return false;
	pos = l.next;
	if (der[pos] !== 0x02)
		return false;
	l = readDerLength(der, pos + 1);
	if (!l)
		return false;
	pos = l.next + l.len;
	if (der[pos] !== 0x02)
		return false;
	l = readDerLength(der, pos + 1);
	if (!l || l.len !== 3 || l.next + l.len !== der.length)
		return false;
	return der[l.next] === 0x01 && der[l.next + 1] === 0x00 && der[l.next + 2] === 0x01;
}

// Curves that are safe to use across all deployment targets.
// All other curves in objSupportedPemTypes are blocked for new AAs after pemCurvesFixMci.
var objSafePemTypes = new Set([
	'06072a8648ce3d020106082a8648ce3d030107', // prime256v1 (P-256)
	'06072a8648ce3d020106052b81040021',        // secp224r1  (P-224)
	'06072a8648ce3d020106052b81040022',        // secp384r1  (P-384)
	'06072a8648ce3d020106052b8104000a',        // secp256k1  (verified via secp256k1 npm, not OpenSSL)
	'06092a864886f70d0101010500',              // RSA (PKCS #1)
]);

var objSupportedPemTypes = {
	'06072a8648ce3d020106092b2403030208010101': {
		name: 'brainpoolP160r1',
		hex_pub_key_length: 80,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106092b2403030208010102': {
		name: 'brainpoolP160t1',
		hex_pub_key_length: 80,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106092b2403030208010103': {
		name: 'brainpoolP192r1',
		hex_pub_key_length: 96,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106092b2403030208010104': {
		name: 'brainpoolP192t1',
		hex_pub_key_length: 96,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106092b2403030208010105': {
		name: 'brainpoolP224r1',
		hex_pub_key_length: 112,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106092b2403030208010106': {
		name: 'brainpoolP224t1',
		hex_pub_key_length: 112,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106092b2403030208010107': {
		name: 'brainpoolP256r1',
		hex_pub_key_length: 128,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106092b2403030208010108': {
		name: 'brainpoolP256t1',
		hex_pub_key_length: 128,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106082a8648ce3d030101': {
		name: 'prime192v1',
		hex_pub_key_length: 96,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106082a8648ce3d030102': {
		name: 'prime192v2',
		hex_pub_key_length: 96,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106082a8648ce3d030103': {
		name: 'prime192v3',
		hex_pub_key_length: 96,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106082a8648ce3d030104': {
		name: 'prime239v1',
		hex_pub_key_length: 120,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106082a8648ce3d030105': {
		name: 'prime239v2',
		hex_pub_key_length: 120,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106082a8648ce3d030106': {
		name: 'prime239v3',
		hex_pub_key_length: 120,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106082a8648ce3d030107': {
		name: 'prime256v1',
		hex_pub_key_length: 128,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b81040006': {
		name: 'secp112r1',
		hex_pub_key_length: 56,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b81040007': {
		name: 'secp112r2',
		hex_pub_key_length: 56,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b8104001c': {
		name: 'secp128r1',
		hex_pub_key_length: 64,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b8104001d': {
		name: 'secp128r2',
		hex_pub_key_length: 64,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b81040009': {
		name: 'secp160k1',
		hex_pub_key_length: 80,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b81040008': {
		name: 'secp160r1',
		hex_pub_key_length: 80,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b8104001e': {
		name: 'secp160r2',
		hex_pub_key_length: 80,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b8104001f': {
		name: 'secp192k1',
		hex_pub_key_length: 96,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b81040020': {
		name: 'secp224k1',
		hex_pub_key_length: 112,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b81040021': {
		name: 'secp224r1',
		hex_pub_key_length: 112,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b8104000a': {
		name: 'secp256k1',
		hex_pub_key_length: 128,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b81040022': {
		name: 'secp384r1',
		hex_pub_key_length: 192,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b81040004': {
		name: 'sect113r1',
		hex_pub_key_length: 60,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b81040005': {
		name: 'sect113r2',
		hex_pub_key_length: 60,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b81040016': {
		name: 'sect131r1',
		hex_pub_key_length: 68,
		algo: 'ECDSA'
	},
	'06072a8648ce3d020106052b81040017': {
		name: 'sect131r2',
		hex_pub_key_length: 68,
		algo: 'ECDSA'
	},
	'06072a8648ce3d02010605672b010401': {
		name: 'wap-wsg-idm-ecid-wtls1',
		hex_pub_key_length: 60,
		algo: 'ECDSA'
	},
	'06072a8648ce3d02010605672b010404': {
		name: 'wap-wsg-idm-ecid-wtls4',
		hex_pub_key_length: 60,
		algo: 'ECDSA'
	},
	'06072a8648ce3d02010605672b010406': {
		name: 'wap-wsg-idm-ecid-wtls6',
		hex_pub_key_length: 56,
		algo: 'ECDSA'
	},
	'06072a8648ce3d02010605672b010407': {
		name: 'wap-wsg-idm-ecid-wtls7',
		hex_pub_key_length: 80,
		algo: 'ECDSA'
	},
	'06072a8648ce3d02010605672b010408': {
		name: 'wap-wsg-idm-ecid-wtls8',
		hex_pub_key_length: 56,
		algo: 'ECDSA'
	},
	'06072a8648ce3d02010605672b010409': {
		name: 'wap-wsg-idm-ecid-wtls9',
		hex_pub_key_length: 80,
		algo: 'ECDSA'
	},
	'06092a864886f70d0101010500':{
		name: 'PKCS #1',
		algo: 'RSA'
	}
};


exports.signMessageWithRsaPemPrivKey = signMessageWithRsaPemPrivKey;
exports.sign = sign;
exports.verify = verify;
exports.verifyMessageWithPemPubKey = verifyMessageWithPemPubKey;
exports.signMessageWithEcPemPrivKey = signMessageWithEcPemPrivKey;
exports.vrfGenerate = vrfGenerate;
exports.validateAndFormatPemPubKey = validateAndFormatPemPubKey;