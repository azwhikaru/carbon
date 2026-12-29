use sha2::{Digest, Sha256, Sha384, Sha512};
use std::fs::File;
use std::io::Read;
use std::path::PathBuf;

const BUF_SIZE: usize = 256 * 1024;

// --- IEEE 802.3 CRC-32 ---
struct Crc32Hasher {
    state: u32,
}

impl Crc32Hasher {
    fn new() -> Self {
        Self { state: 0xFFFF_FFFF }
    }

    fn update(&mut self, bytes: &[u8]) {
        let mut crc = self.state;
        for &b in bytes {
            crc ^= b as u32;
            for _ in 0..8 {
                if crc & 1 != 0 {
                    crc = (crc >> 1) ^ 0xEDB8_8320;
                } else {
                    crc >>= 1;
                }
            }
        }
        self.state = crc;
    }

    fn finalize(self) -> u32 {
        !self.state
    }
}

// --- RFC 1321 MD5 ---
struct Md5Hasher {
    state: [u32; 4],
    count: u64,
    buffer: [u8; 64],
}

impl Md5Hasher {
    const SHIFTS: [u32; 64] = [
        7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
        5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
        4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
        6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];

    const K: [u32; 64] = [
        0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
        0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
        0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
        0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
        0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
        0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
        0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
        0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
    ];

    fn new() -> Self {
        Self {
            state: [0x6745_2301, 0xefcd_ab89, 0x98ba_dcfe, 0x1032_5476],
            count: 0,
            buffer: [0u8; 64],
        }
    }

    fn update(&mut self, mut input: &[u8]) {
        let mut idx = (self.count & 63) as usize;
        self.count = self.count.wrapping_add(input.len() as u64);

        while !input.is_empty() {
            let take = (64 - idx).min(input.len());
            self.buffer[idx..idx + take].copy_from_slice(&input[..take]);
            idx += take;
            input = &input[take..];
            if idx == 64 {
                let block = self.buffer;
                self.transform(&block);
                idx = 0;
            }
        }
    }

    fn transform(&mut self, block: &[u8; 64]) {
        let mut m = [0u32; 16];
        for i in 0..16 {
            m[i] = u32::from_le_bytes([
                block[i * 4],
                block[i * 4 + 1],
                block[i * 4 + 2],
                block[i * 4 + 3],
            ]);
        }

        let (mut a, mut b, mut c, mut d) = (
            self.state[0],
            self.state[1],
            self.state[2],
            self.state[3],
        );

        for i in 0..64 {
            let (f, g) = if i < 16 {
                ((b & c) | (!b & d), i)
            } else if i < 32 {
                ((d & b) | (!d & c), (5 * i + 1) % 16)
            } else if i < 48 {
                (b ^ c ^ d, (3 * i + 5) % 16)
            } else {
                (c ^ (b | !d), (7 * i) % 16)
            };
            let temp = d;
            d = c;
            c = b;
            let sum = a.wrapping_add(f).wrapping_add(Self::K[i]).wrapping_add(m[g]);
            b = b.wrapping_add(sum.rotate_left(Self::SHIFTS[i]));
            a = temp;
        }

        self.state[0] = self.state[0].wrapping_add(a);
        self.state[1] = self.state[1].wrapping_add(b);
        self.state[2] = self.state[2].wrapping_add(c);
        self.state[3] = self.state[3].wrapping_add(d);
    }

    fn finalize(mut self) -> [u8; 16] {
        let bit_len = self.count.wrapping_mul(8);
        let idx = (self.count & 63) as usize;
        let pad_len = if idx < 56 { 56 - idx } else { 120 - idx };
        let mut pad = vec![0u8; pad_len];
        pad[0] = 0x80;
        self.update(&pad);
        self.update(&bit_len.to_le_bytes());

        let mut out = [0u8; 16];
        for i in 0..4 {
            out[i * 4..i * 4 + 4].copy_from_slice(&self.state[i].to_le_bytes());
        }
        out
    }
}

// --- RFC 3174 SHA-1 ---
struct Sha1Hasher {
    state: [u32; 5],
    count: u64,
    buffer: [u8; 64],
}

impl Sha1Hasher {
    fn new() -> Self {
        Self {
            state: [
                0x6745_2301,
                0xefcd_ab89,
                0x98ba_dcfe,
                0x1032_5476,
                0xc3d2_e1f0,
            ],
            count: 0,
            buffer: [0u8; 64],
        }
    }

    fn update(&mut self, mut input: &[u8]) {
        let mut idx = (self.count & 63) as usize;
        self.count = self.count.wrapping_add(input.len() as u64);

        while !input.is_empty() {
            let take = (64 - idx).min(input.len());
            self.buffer[idx..idx + take].copy_from_slice(&input[..take]);
            idx += take;
            input = &input[take..];
            if idx == 64 {
                let block = self.buffer;
                self.transform(&block);
                idx = 0;
            }
        }
    }

    fn transform(&mut self, block: &[u8; 64]) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                block[i * 4],
                block[i * 4 + 1],
                block[i * 4 + 2],
                block[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }

        let (mut a, mut b, mut c, mut d, mut e) = (
            self.state[0],
            self.state[1],
            self.state[2],
            self.state[3],
            self.state[4],
        );

        for i in 0..80 {
            let (f, k) = if i < 20 {
                ((b & c) | (!b & d), 0x5a82_7999u32)
            } else if i < 40 {
                (b ^ c ^ d, 0x6ed9_eba1u32)
            } else if i < 60 {
                ((b & c) | (b & d) | (c & d), 0x8f1b_bcdcu32)
            } else {
                (b ^ c ^ d, 0xca62_c1d6u32)
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(w[i]);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }

        self.state[0] = self.state[0].wrapping_add(a);
        self.state[1] = self.state[1].wrapping_add(b);
        self.state[2] = self.state[2].wrapping_add(c);
        self.state[3] = self.state[3].wrapping_add(d);
        self.state[4] = self.state[4].wrapping_add(e);
    }

    fn finalize(mut self) -> [u8; 20] {
        let bit_len = self.count.wrapping_mul(8);
        let idx = (self.count & 63) as usize;
        let pad_len = if idx < 56 { 56 - idx } else { 120 - idx };
        let mut pad = vec![0u8; pad_len];
        pad[0] = 0x80;
        self.update(&pad);
        self.update(&bit_len.to_be_bytes());

        let mut out = [0u8; 20];
        for i in 0..5 {
            out[i * 4..i * 4 + 4].copy_from_slice(&self.state[i].to_be_bytes());
        }
        out
    }
}

fn to_hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut s, "{b:02x}");
    }
    s
}

fn normalize_algo(algorithm: &str) -> Result<&'static str, String> {
    match algorithm.trim().to_ascii_lowercase().replace('-', "").as_str() {
        "crc32" => Ok("crc32"),
        "md5" => Ok("md5"),
        "sha1" => Ok("sha1"),
        "sha256" => Ok("sha256"),
        "sha384" => Ok("sha384"),
        "sha512" => Ok("sha512"),
        other => Err(format!("Unsupported hash algorithm: {other}")),
    }
}

fn hash_reader<R: Read>(mut reader: R, algo: &str) -> Result<String, String> {
    let mut buf = vec![0u8; BUF_SIZE];
    match algo {
        "crc32" => {
            let mut h = Crc32Hasher::new();
            loop {
                let n = reader.read(&mut buf).map_err(|e| format!("Read error: {e}"))?;
                if n == 0 {
                    break;
                }
                h.update(&buf[..n]);
            }
            Ok(format!("{:08x}", h.finalize()))
        }
        "md5" => {
            let mut h = Md5Hasher::new();
            loop {
                let n = reader.read(&mut buf).map_err(|e| format!("Read error: {e}"))?;
                if n == 0 {
                    break;
                }
                h.update(&buf[..n]);
            }
            Ok(to_hex(&h.finalize()))
        }
        "sha1" => {
            let mut h = Sha1Hasher::new();
            loop {
                let n = reader.read(&mut buf).map_err(|e| format!("Read error: {e}"))?;
                if n == 0 {
                    break;
                }
                h.update(&buf[..n]);
            }
            Ok(to_hex(&h.finalize()))
        }
        "sha256" => {
            let mut h = Sha256::new();
            loop {
                let n = reader.read(&mut buf).map_err(|e| format!("Read error: {e}"))?;
                if n == 0 {
                    break;
                }
                h.update(&buf[..n]);
            }
            Ok(format!("{:x}", h.finalize()))
        }
        "sha384" => {
            let mut h = Sha384::new();
            loop {
                let n = reader.read(&mut buf).map_err(|e| format!("Read error: {e}"))?;
                if n == 0 {
                    break;
                }
                h.update(&buf[..n]);
            }
            Ok(format!("{:x}", h.finalize()))
        }
        "sha512" => {
            let mut h = Sha512::new();
            loop {
                let n = reader.read(&mut buf).map_err(|e| format!("Read error: {e}"))?;
                if n == 0 {
                    break;
                }
                h.update(&buf[..n]);
            }
            Ok(format!("{:x}", h.finalize()))
        }
        _ => Err(format!("Unsupported hash algorithm: {algo}")),
    }
}

pub fn hash_bytes(data: &[u8], algorithm: &str) -> Result<String, String> {
    let algo = normalize_algo(algorithm)?;
    hash_reader(data, algo)
}

pub async fn compute_file_hash(file_path: PathBuf, algorithm: &str) -> Result<String, String> {
    let algo = normalize_algo(algorithm)?;
    tokio::task::spawn_blocking(move || -> Result<String, String> {
        let file = File::open(&file_path).map_err(|e| format!("File error: {e}"))?;
        hash_reader(file, algo)
    })
    .await
    .map_err(|e| format!("Hash task error: {e}"))?
}
