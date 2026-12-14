#![cfg_attr(target_arch = "wasm32", no_std)]

use x402_solver_core::{scrypt_1024_1_1, sha256d, solve_batch};

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    loop {}
}

static mut HEADER_BUF: [u8; 80] = [0u8; 80];
static mut TARGET_BUF: [u8; 32] = [0u8; 32];
static mut DIGEST_BUF: [u8; 32] = [0u8; 32];
static mut SCRATCH_V: [[u32; 32]; 1024] = [[0u32; 32]; 1024];

#[no_mangle]
pub extern "C" fn header_ptr() -> *mut u8 {
    core::ptr::addr_of_mut!(HEADER_BUF) as *mut u8
}

#[no_mangle]
pub extern "C" fn target_ptr() -> *mut u8 {
    core::ptr::addr_of_mut!(TARGET_BUF) as *mut u8
}

#[no_mangle]
pub extern "C" fn digest_ptr() -> *mut u8 {
    core::ptr::addr_of_mut!(DIGEST_BUF) as *mut u8
}

#[no_mangle]
pub unsafe extern "C" fn hash_header(algo: i32) {
    let header = &*core::ptr::addr_of!(HEADER_BUF);
    let digest = if algo == 1 {
        scrypt_1024_1_1(header, &mut *core::ptr::addr_of_mut!(SCRATCH_V))
    } else {
        sha256d(header)
    };
    (*core::ptr::addr_of_mut!(DIGEST_BUF)).copy_from_slice(&digest);
}

#[no_mangle]
pub unsafe extern "C" fn solve_work_batch(algo: i32, start_nonce: u32, count: u32) -> i64 {
    let header = &mut *core::ptr::addr_of_mut!(HEADER_BUF);
    let target = &*core::ptr::addr_of!(TARGET_BUF);
    let scratch = &mut *core::ptr::addr_of_mut!(SCRATCH_V);
    match solve_batch(algo == 1, header, target, start_nonce, count, scratch) {
        Some(nonce) => (1i64 << 32) | (nonce as i64),
        None => 0,
    }
}
