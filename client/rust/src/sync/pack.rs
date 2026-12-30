use std::{
    collections::BTreeMap,
    fmt::Write as _,
    io::{Read, Write},
};

use flate2::{read::ZlibDecoder, write::ZlibEncoder, Compression};
use sha2::{Digest, Sha256};

use super::crypto;

pub const PACK_MAGIC: &[u8; 8] = b"YGGPACK1";
pub const MAX_PACK_ENTRIES: usize = 50_000;
pub const MAX_PACK_PATH_BYTES: usize = 4096;
pub const MAX_PACK_SINGLE_FILE_BYTES: usize = 192 * 1024 * 1024;
pub const MAX_PACK_TOTAL_BYTES: usize = 256 * 1024 * 1024;
const MAX_SAFE_SLOT_BYTES: usize = 48;
const INVALID_PACK: &str = "sync_remote_pack_invalid";
const INVALID_PATH: &str = "sync_remote_path_invalid";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum PackCodec {
    Raw = 0,
    Deflate = 1,
}

impl PackCodec {
    fn from_byte(byte: u8) -> Result<Self, String> {
        match byte {
            0 => Ok(Self::Raw),
            1 => Ok(Self::Deflate),
            _ => Err(INVALID_PACK.into()),
        }
    }
}

pub fn work_slot_for_path(path: &str) -> (String, PackCodec) {
    match path {
        "meta.json" => ("meta".into(), PackCodec::Deflate),
        "cover.png" => ("cover".into(), PackCodec::Raw),
        "origin_card.json" => ("origin_card".into(), PackCodec::Deflate),
        _ => {
            if let Some(id) = path
                .strip_prefix("saves/")
                .and_then(|rest| rest.strip_suffix(".json"))
            {
                (format!("save-{id}"), PackCodec::Deflate)
            } else {
                ("content".into(), PackCodec::Deflate)
            }
        }
    }
}

pub fn content_slot_for_path(_path: &str) -> (String, PackCodec) {
    ("content".into(), PackCodec::Deflate)
}

fn sanitize_slot(slot: &str) -> String {
    let mut out = String::new();
    let mut prev_underscore = false;
    for ch in slot.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' {
            out.push(ch);
            prev_underscore = false;
        } else if !prev_underscore && !out.is_empty() {
            out.push('_');
            prev_underscore = true;
        }
        if out.len() >= MAX_SAFE_SLOT_BYTES {
            break;
        }
    }
    while out.ends_with('_') {
        out.pop();
    }
    if out.is_empty() {
        "slot".into()
    } else {
        out
    }
}

pub fn compute_pack_rel(slot: &str, encrypted: bool, entries: &BTreeMap<String, String>) -> String {
    let mut hasher = Sha256::new();
    hasher.update(format!("ygg-pack-v1\n{slot}\nenc={encrypted}\n").as_bytes());
    for (path, plain_sha256) in entries {
        hasher.update(path.as_bytes());
        hasher.update([0]);
        hasher.update(plain_sha256.as_bytes());
        hasher.update([b'\n']);
    }
    let digest = hasher.finalize();
    let mut hash24 = String::with_capacity(24);
    for byte in &digest[..12] {
        let _ = write!(hash24, "{byte:02x}");
    }
    let safe_slot = sanitize_slot(slot);
    format!("packs/{safe_slot}-{hash24}.pack")
}

pub fn validate_pack_rel(pack_rel: &str) -> Result<(), String> {
    let Some(file_name) = pack_rel.strip_prefix("packs/") else {
        return Err(INVALID_PATH.into());
    };
    if file_name.is_empty()
        || file_name.len() > MAX_PACK_PATH_BYTES
        || !file_name.ends_with(".pack")
        || file_name.starts_with('.')
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains("..")
        || !file_name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    {
        return Err(INVALID_PATH.into());
    }
    Ok(())
}

pub fn encode_pack(codec: PackCodec, files: &BTreeMap<String, Vec<u8>>) -> Result<Vec<u8>, String> {
    if files.len() > MAX_PACK_ENTRIES {
        return Err(INVALID_PACK.into());
    }
    let mut frame_len = 4usize;
    let mut data_total = 0usize;
    for (path, data) in files {
        if path.len() > MAX_PACK_PATH_BYTES || data.len() > MAX_PACK_SINGLE_FILE_BYTES {
            return Err(INVALID_PACK.into());
        }
        data_total = data_total.checked_add(data.len()).ok_or(INVALID_PACK)?;
        if data_total > MAX_PACK_TOTAL_BYTES {
            return Err(INVALID_PACK.into());
        }
        frame_len = frame_len
            .checked_add(4)
            .and_then(|n| n.checked_add(path.len()))
            .and_then(|n| n.checked_add(8))
            .and_then(|n| n.checked_add(data.len()))
            .ok_or(INVALID_PACK)?;
        if frame_len > MAX_PACK_TOTAL_BYTES {
            return Err(INVALID_PACK.into());
        }
    }

    let mut frame = Vec::with_capacity(frame_len);
    frame.extend_from_slice(&(files.len() as u32).to_le_bytes());
    for (path, data) in files {
        frame.extend_from_slice(&(path.len() as u32).to_le_bytes());
        frame.extend_from_slice(path.as_bytes());
        frame.extend_from_slice(&(data.len() as u64).to_le_bytes());
        frame.extend_from_slice(data);
    }

    let mut out = Vec::with_capacity(9 + frame.len().min(64 * 1024));
    out.extend_from_slice(PACK_MAGIC);
    out.push(codec as u8);
    match codec {
        PackCodec::Raw => {
            out.extend_from_slice(&frame);
        }
        PackCodec::Deflate => {
            let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
            encoder
                .write_all(&frame)
                .map_err(|_| INVALID_PACK.to_string())?;
            let compressed = encoder.finish().map_err(|_| INVALID_PACK.to_string())?;
            out.extend_from_slice(&compressed);
        }
    }
    Ok(out)
}

pub fn decode_pack(
    raw: &[u8],
    validate: impl Fn(&str) -> Result<(), String>,
) -> Result<BTreeMap<String, Vec<u8>>, String> {
    if raw.len() < 9 || &raw[..8] != PACK_MAGIC {
        return Err(INVALID_PACK.into());
    }
    let codec = PackCodec::from_byte(raw[8])?;
    let payload = &raw[9..];
    let frame_owned;
    let frame = match codec {
        PackCodec::Raw => {
            if payload.len() > MAX_PACK_TOTAL_BYTES {
                return Err(INVALID_PACK.into());
            }
            payload
        }
        PackCodec::Deflate => {
            let mut decoder = ZlibDecoder::new(payload);
            let mut buf = Vec::new();
            (&mut decoder)
                .take((MAX_PACK_TOTAL_BYTES as u64) + 1)
                .read_to_end(&mut buf)
                .map_err(|_| INVALID_PACK.to_string())?;
            if buf.len() > MAX_PACK_TOTAL_BYTES || decoder.total_in() != payload.len() as u64 {
                return Err(INVALID_PACK.into());
            }
            frame_owned = buf;
            frame_owned.as_slice()
        }
    };

    let mut offset = 0usize;
    let count = read_u32_le(frame, &mut offset)? as usize;
    if count > MAX_PACK_ENTRIES {
        return Err(INVALID_PACK.into());
    }

    let mut files = BTreeMap::new();
    let mut data_total = 0usize;
    for _ in 0..count {
        let path_len = read_u32_le(frame, &mut offset)? as usize;
        if path_len > MAX_PACK_PATH_BYTES || frame.len() - offset < path_len {
            return Err(INVALID_PACK.into());
        }
        let path_bytes = &frame[offset..offset + path_len];
        offset += path_len;
        let path = std::str::from_utf8(path_bytes)
            .map_err(|_| INVALID_PACK.to_string())?
            .to_string();
        validate(&path)?;

        let data_len_u64 = read_u64_le(frame, &mut offset)?;
        if data_len_u64 > MAX_PACK_SINGLE_FILE_BYTES as u64
            || data_len_u64 > (frame.len() - offset) as u64
        {
            return Err(INVALID_PACK.into());
        }
        let data_len = data_len_u64 as usize;
        data_total = data_total.checked_add(data_len).ok_or(INVALID_PACK)?;
        if data_total > MAX_PACK_TOTAL_BYTES {
            return Err(INVALID_PACK.into());
        }
        let data = frame[offset..offset + data_len].to_vec();
        offset += data_len;
        if files.insert(path, data).is_some() {
            return Err(INVALID_PACK.into());
        }
    }

    if offset != frame.len() {
        return Err(INVALID_PACK.into());
    }
    Ok(files)
}

fn read_u32_le(frame: &[u8], offset: &mut usize) -> Result<u32, String> {
    if frame.len() - *offset < 4 {
        return Err(INVALID_PACK.into());
    }
    let bytes: [u8; 4] = frame[*offset..*offset + 4]
        .try_into()
        .map_err(|_| INVALID_PACK.to_string())?;
    *offset += 4;
    Ok(u32::from_le_bytes(bytes))
}

fn read_u64_le(frame: &[u8], offset: &mut usize) -> Result<u64, String> {
    if frame.len() - *offset < 8 {
        return Err(INVALID_PACK.into());
    }
    let bytes: [u8; 8] = frame[*offset..*offset + 8]
        .try_into()
        .map_err(|_| INVALID_PACK.to_string())?;
    *offset += 8;
    Ok(u64::from_le_bytes(bytes))
}

pub async fn encode_remote_pack_async(
    codec: PackCodec,
    files: BTreeMap<String, Vec<u8>>,
    encrypted: bool,
    passphrase: String,
    aad: String,
) -> Result<Vec<u8>, String> {
    tokio::task::spawn_blocking(move || {
        let encoded = encode_pack(codec, &files)?;
        if encrypted {
            let envelope = crypto::encrypt(&passphrase, &aad, &encoded)?;
            serde_json::to_vec(&envelope).map_err(|_| "sync_remote_json_invalid".to_string())
        } else {
            Ok(encoded)
        }
    })
    .await
    .map_err(|_| "sync_local_task_failed".to_string())?
}

pub async fn decode_remote_pack_async(
    raw: Vec<u8>,
    encrypted: bool,
    passphrase: String,
    aad: String,
    validate: fn(&str) -> Result<(), String>,
) -> Result<BTreeMap<String, Vec<u8>>, String> {
    tokio::task::spawn_blocking(move || {
        let pack_bytes = if encrypted {
            let envelope: crypto::Envelope =
                serde_json::from_slice(&raw).map_err(|_| crypto::AUTHENTICATION_FAILED)?;
            crypto::decrypt(&passphrase, &aad, envelope)?
        } else {
            raw
        };
        decode_pack(&pack_bytes, validate)
    })
    .await
    .map_err(|_| "sync_local_task_failed".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn allow_all(_path: &str) -> Result<(), String> {
        Ok(())
    }

    #[test]
    fn raw_and_deflate_roundtrip_and_determinism() {
        let mut files = BTreeMap::new();
        files.insert(
            "files/世界书/条目.txt".to_string(),
            "重复的世界观设定。".repeat(200).into_bytes(),
        );
        files.insert("cover.png".to_string(), vec![0x89, 0x50, 0x4E, 0x47, 1, 2]);

        let raw_encoded = encode_pack(PackCodec::Raw, &files).unwrap();
        assert_eq!(&raw_encoded[..8], PACK_MAGIC);
        assert_eq!(raw_encoded[8], PackCodec::Raw as u8);
        assert_eq!(decode_pack(&raw_encoded, allow_all).unwrap(), files);

        let deflated_a = encode_pack(PackCodec::Deflate, &files).unwrap();
        let deflated_b = encode_pack(PackCodec::Deflate, &files).unwrap();
        assert_eq!(deflated_a, deflated_b);
        assert_eq!(deflated_a[8], PackCodec::Deflate as u8);
        assert!(deflated_a.len() < raw_encoded.len() / 5);
        assert_eq!(decode_pack(&deflated_a, allow_all).unwrap(), files);
    }

    #[tokio::test]
    async fn encrypted_pack_roundtrip_and_aad_isolation() {
        let mut files = BTreeMap::new();
        files.insert("files/ch1.md".into(), b"secret draft".to_vec());
        let aad = format!("{}:work-1/packs/content-abc.pack", crypto::WORK_PACK);
        let other_aad = format!("{}:work-2/packs/content-abc.pack", crypto::WORK_PACK);

        let enc = encode_remote_pack_async(
            PackCodec::Deflate,
            files.clone(),
            true,
            "fixture-passphrase".into(),
            aad.clone(),
        )
        .await
        .unwrap();
        let text = String::from_utf8_lossy(&enc);
        assert!(!text.contains("secret draft"));
        assert!(!text.contains("ch1.md"));

        let decoded = decode_remote_pack_async(
            enc.clone(),
            true,
            "fixture-passphrase".into(),
            aad.clone(),
            allow_all,
        )
        .await
        .unwrap();
        assert_eq!(decoded, files);

        assert_eq!(
            decode_remote_pack_async(
                enc.clone(),
                true,
                "wrong-passphrase".into(),
                aad.clone(),
                allow_all,
            )
            .await
            .unwrap_err(),
            crypto::AUTHENTICATION_FAILED
        );
        assert_eq!(
            decode_remote_pack_async(
                enc.clone(),
                true,
                "fixture-passphrase".into(),
                other_aad,
                allow_all,
            )
            .await
            .unwrap_err(),
            crypto::AUTHENTICATION_FAILED
        );
        assert_eq!(
            decode_remote_pack_async(
                b"not-json".to_vec(),
                true,
                "fixture-passphrase".into(),
                aad,
                allow_all,
            )
            .await
            .unwrap_err(),
            crypto::AUTHENTICATION_FAILED
        );
    }

    #[test]
    fn rejects_truncation_trailing_bytes_unknown_codec_and_bad_validator() {
        let mut files = BTreeMap::new();
        files.insert("meta.json".into(), b"{}".to_vec());

        for codec in [PackCodec::Raw, PackCodec::Deflate] {
            let encoded = encode_pack(codec, &files).unwrap();
            assert_eq!(
                decode_pack(&encoded[..encoded.len() - 1], allow_all).unwrap_err(),
                INVALID_PACK
            );
            let mut trailing = encoded.clone();
            trailing.push(0xAA);
            assert_eq!(decode_pack(&trailing, allow_all).unwrap_err(), INVALID_PACK);
        }

        let mut bad_codec = encode_pack(PackCodec::Raw, &files).unwrap();
        bad_codec[8] = 9;
        assert_eq!(
            decode_pack(&bad_codec, allow_all).unwrap_err(),
            INVALID_PACK
        );

        let mut bad_magic = encode_pack(PackCodec::Raw, &files).unwrap();
        bad_magic[0] = b'X';
        assert_eq!(
            decode_pack(&bad_magic, allow_all).unwrap_err(),
            INVALID_PACK
        );

        let encoded = encode_pack(PackCodec::Raw, &files).unwrap();
        assert_eq!(
            decode_pack(&encoded, |_| Err(INVALID_PATH.into())).unwrap_err(),
            INVALID_PATH
        );

        // Huge unvalidated data_len in header must fail without allocating
        let mut crafted = Vec::new();
        crafted.extend_from_slice(PACK_MAGIC);
        crafted.push(PackCodec::Raw as u8);
        crafted.extend_from_slice(&1u32.to_le_bytes());
        crafted.extend_from_slice(&1u32.to_le_bytes());
        crafted.push(b'a');
        crafted.extend_from_slice(&u64::MAX.to_le_bytes());
        assert_eq!(decode_pack(&crafted, allow_all).unwrap_err(), INVALID_PACK);
    }

    #[test]
    fn rejects_deflate_bomb_above_limit() {
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
        let chunk = vec![0u8; 1024 * 1024];
        for _ in 0..257 {
            encoder.write_all(&chunk).unwrap();
        }
        let compressed = encoder.finish().unwrap();
        let mut raw = Vec::with_capacity(9 + compressed.len());
        raw.extend_from_slice(PACK_MAGIC);
        raw.push(PackCodec::Deflate as u8);
        raw.extend_from_slice(&compressed);
        assert_eq!(decode_pack(&raw, allow_all).unwrap_err(), INVALID_PACK);
    }

    #[test]
    fn validates_pack_rel_and_sanitizes_unicode_save_slot() {
        let hashes = BTreeMap::from([("meta.json".to_string(), "a".repeat(64))]);
        let normal = compute_pack_rel("meta", false, &hashes);
        assert!(normal.starts_with("packs/meta-"));
        assert!(normal.ends_with(".pack"));
        validate_pack_rel(&normal).unwrap();

        let (unicode_slot, codec) = work_slot_for_path("saves/主线 存档.1.json");
        assert_eq!(codec, PackCodec::Deflate);
        assert_eq!(unicode_slot, "save-主线 存档.1");
        let unicode_rel = compute_pack_rel(&unicode_slot, false, &hashes);
        assert!(unicode_rel.starts_with("packs/save-"));
        assert!(unicode_rel.ends_with(".pack"));
        validate_pack_rel(&unicode_rel).unwrap();

        let distinct_slot = work_slot_for_path("saves/主线 存档-2.json").0;
        let distinct_rel = compute_pack_rel(&distinct_slot, false, &hashes);
        validate_pack_rel(&distinct_rel).unwrap();
        assert_ne!(unicode_rel, distinct_rel);

        let same_sanitized_a = compute_pack_rel("save-a.b", false, &hashes);
        let same_sanitized_b = compute_pack_rel("save-a b", false, &hashes);
        validate_pack_rel(&same_sanitized_a).unwrap();
        validate_pack_rel(&same_sanitized_b).unwrap();
        assert_ne!(same_sanitized_a, same_sanitized_b);

        let fallback = compute_pack_rel("...", false, &hashes);
        assert!(fallback.starts_with("packs/slot-"));
        validate_pack_rel(&fallback).unwrap();

        let enc_rel = compute_pack_rel("content", true, &hashes);
        let plain_rel = compute_pack_rel("content", false, &hashes);
        assert_ne!(enc_rel, plain_rel);

        for invalid in [
            "files/meta.json",
            "packs/",
            "packs/.pack",
            "packs/.hidden.pack",
            "packs/sub/a.pack",
            "packs/a\\b.pack",
            "packs/a..b.pack",
            "packs/中文.pack",
            "packs/space name.pack",
            "packs/wrong.zip",
        ] {
            assert_eq!(validate_pack_rel(invalid).unwrap_err(), INVALID_PATH);
        }
    }
}
