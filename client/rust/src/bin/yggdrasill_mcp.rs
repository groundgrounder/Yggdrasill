#[cfg(any(target_os = "android", target_os = "ios"))]
fn main() {}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn main() {
    if let Err(err) = ygg_rust_core::mcp::run_cli_from_env() {
        eprintln!("yggdrasill-mcp: {err}");
        std::process::exit(1);
    }
}
