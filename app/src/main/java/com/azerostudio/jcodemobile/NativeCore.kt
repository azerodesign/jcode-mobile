package com.azerostudio.jcodemobile

/**
 * JNI bridge to Rust core — STUB, not wired yet.
 * Blocker: no Android NDK / aarch64-linux-android target in the build VM,
 * so libjcode_mobile_core.so cannot be produced for the APK today.
 * Kotlin mirrors (Models.kt, DiffParser.kt) carry the logic meanwhile.
 * Rust side: rust/src/jni.rs (feature "jni"). TODO when NDK exists:
 * loadLibrary + external funs for parseDiff / frame building.
 */
object NativeCore {
    val isWired: Boolean = false
    fun version(): String = "kotlin-mirror (rust core belum di-wire via JNI)"
}
