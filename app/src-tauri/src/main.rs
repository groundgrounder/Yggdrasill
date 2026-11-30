// Prevents additional console window on Windows in release; desktop target is macOS + Linux.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    yggdrasill_studio_lib::run();
}
