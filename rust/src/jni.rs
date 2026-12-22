//! Hand-written JNI exports — STUB, not wired into the APK yet.
//!
//! Why not wired: the VM has no Android NDK and no aarch64-linux-android
//! Rust target, so we cannot produce libjcode_mobile_core.so for the APK.
//! The Kotlin app therefore mirrors this crate's models/logic
//! (Models.kt / DiffParser.kt) with identical semantics + unit-testable
//! shapes. When an NDK is available:
//!   rustup target add aarch64-linux-android
//!   cargo build --release --features jni --target aarch64-linux-android
//!   copy .so to app/src/main/jniLibs/arm64-v8a/ and zip it into the APK,
//!   then System.loadLibrary("jcode_mobile_core") in NativeCore.kt.
//!
//! The export below is deliberately dependency-free (raw JNI pointers)
//! and only compiled with `--features jni`.

#![allow(non_snake_case)]

use std::ffi::CString;
use std::os::raw::{c_char, c_void};

type JNIEnv = c_void;
type JClass = c_void;
type JString = *mut c_void;

/// Java: `external fun nativeVersion(): String` in NativeCore.
/// Returns a leaked C string pointer as jstring placeholder — real JNI
/// string creation needs the JNIEnv vtable (NewStringUTF at index 167);
/// implemented properly once we can compile/test against the NDK.
#[no_mangle]
pub extern "C" fn Java_com_azerostudio_jcodemobile_NativeCore_nativeVersion(
    _env: *mut JNIEnv,
    _class: *mut JClass,
) -> JString {
    let s = CString::new(concat!("jcode-mobile-core/", env!("CARGO_PKG_VERSION"))).unwrap();
    s.into_raw() as JString
}

/// Frees a string returned above (host-side tests only).
#[no_mangle]
pub extern "C" fn jcode_mobile_core_free_string(ptr: *mut c_char) {
    if !ptr.is_null() {
        unsafe {
            let _ = CString::from_raw(ptr);
        }
    }
}
