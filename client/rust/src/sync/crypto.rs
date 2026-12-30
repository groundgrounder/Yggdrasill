use std::num::NonZeroU32;

use base64::{engine::general_purpose::STANDARD, Engine};
use ring::{
    aead::{self, Aad, LessSafeKey, Nonce, UnboundKey},
    pbkdf2,
    rand::{SecureRandom, SystemRandom},
};
use serde::{Deserialize, Serialize};

const FORMAT: &str = "ygg-enc-v1";
const KDF: &str = "pbkdf2-sha256";
const ITERATIONS: NonZeroU32 = NonZeroU32::new(210_000).unwrap();

pub const SETTINGS: &str = "ygg-sync-v1:settings";
pub const WORK_FILE: &str = "ygg-sync-v1:work-file";
pub const AGENT_FILE: &str = "ygg-sync-v1:agent-file";
pub const NORMS_FILE: &str = "ygg-sync-v1:norms-file";
pub const WORK_PACK: &str = "ygg-sync-v2:work-pack";
pub const AGENT_PACK: &str = "ygg-sync-v2:agent-pack";
pub const NORMS_PACK: &str = "ygg-sync-v2:norms-pack";
pub const PASSPHRASE_REQUIRED: &str = "sync_passphrase_required";
pub const AUTHENTICATION_FAILED: &str = "sync_authentication_failed";

#[derive(Serialize, Deserialize)]
pub struct Envelope {
    format: String,
    kdf: String,
    iterations: u32,
    salt: String,
    nonce: String,
    ciphertext: String,
}

fn key(passphrase: &str, salt: &[u8]) -> Result<LessSafeKey, String> {
    if passphrase.trim().is_empty() {
        return Err(PASSPHRASE_REQUIRED.into());
    }
    let mut key = [0; 32];
    pbkdf2::derive(
        pbkdf2::PBKDF2_HMAC_SHA256,
        ITERATIONS,
        salt,
        passphrase.as_bytes(),
        &mut key,
    );
    UnboundKey::new(&aead::AES_256_GCM, &key)
        .map(LessSafeKey::new)
        .map_err(|_| AUTHENTICATION_FAILED.into())
}

pub fn encrypt(passphrase: &str, purpose: &str, clear: &[u8]) -> Result<Envelope, String> {
    let rng = SystemRandom::new();
    let mut salt = [0; 16];
    let mut nonce = [0; 12];
    rng.fill(&mut salt)
        .and_then(|_| rng.fill(&mut nonce))
        .map_err(|_| "sync_randomness_failed".to_string())?;
    let mut ciphertext = clear.to_vec();
    key(passphrase, &salt)?
        .seal_in_place_append_tag(
            Nonce::assume_unique_for_key(nonce),
            Aad::from(purpose),
            &mut ciphertext,
        )
        .map_err(|_| AUTHENTICATION_FAILED.to_string())?;
    Ok(Envelope {
        format: FORMAT.into(),
        kdf: KDF.into(),
        iterations: ITERATIONS.get(),
        salt: STANDARD.encode(salt),
        nonce: STANDARD.encode(nonce),
        ciphertext: STANDARD.encode(ciphertext),
    })
}

pub fn decrypt(passphrase: &str, purpose: &str, envelope: Envelope) -> Result<Vec<u8>, String> {
    if envelope.format != FORMAT || envelope.kdf != KDF || envelope.iterations != ITERATIONS.get() {
        return Err("sync_encryption_format_unsupported".into());
    }
    let decode = |value| {
        STANDARD
            .decode(value)
            .map_err(|_| AUTHENTICATION_FAILED.to_string())
    };
    let salt = decode(envelope.salt)?;
    let nonce = decode(envelope.nonce)?;
    if salt.len() != 16 || nonce.len() != 12 {
        return Err(AUTHENTICATION_FAILED.into());
    }
    let mut bytes = decode(envelope.ciphertext)?;
    let nonce =
        Nonce::try_assume_unique_for_key(&nonce).map_err(|_| AUTHENTICATION_FAILED.to_string())?;
    let len = key(passphrase, &salt)?
        .open_in_place(nonce, Aad::from(purpose), &mut bytes)
        .map_err(|_| AUTHENTICATION_FAILED.to_string())?
        .len();
    bytes.truncate(len);
    Ok(bytes)
}

pub async fn encrypt_async(
    passphrase: String,
    purpose: String,
    clear: Vec<u8>,
) -> Result<Envelope, String> {
    tokio::task::spawn_blocking(move || encrypt(&passphrase, &purpose, &clear))
        .await
        .map_err(|_| "sync_encryption_task_failed".to_string())?
}

pub async fn decrypt_async(
    passphrase: String,
    purpose: String,
    envelope: Envelope,
) -> Result<Vec<u8>, String> {
    tokio::task::spawn_blocking(move || decrypt(&passphrase, &purpose, envelope))
        .await
        .map_err(|_| AUTHENTICATION_FAILED.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn authenticates_passphrase_ciphertext_and_purpose() {
        let seal = || encrypt("fixture passphrase", SETTINGS, b"private").unwrap();
        assert_eq!(
            decrypt("fixture passphrase", SETTINGS, seal()).unwrap(),
            b"private"
        );
        assert_eq!(
            decrypt("different", SETTINGS, seal()).unwrap_err(),
            AUTHENTICATION_FAILED
        );
        assert_eq!(
            decrypt("fixture passphrase", WORK_FILE, seal()).unwrap_err(),
            AUTHENTICATION_FAILED
        );
        let mut envelope = seal();
        let mut data = STANDARD.decode(&envelope.ciphertext).unwrap();
        data[0] ^= 1;
        envelope.ciphertext = STANDARD.encode(data);
        assert_eq!(
            decrypt("fixture passphrase", SETTINGS, envelope).unwrap_err(),
            AUTHENTICATION_FAILED
        );
    }
}
