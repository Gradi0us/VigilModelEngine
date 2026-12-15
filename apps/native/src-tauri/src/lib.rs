#[tauri::command]
fn edge_stretch(rest: [f64; 3], deformed: [f64; 3]) -> f64 {
    vigil_geometry_core::edge_stretch(rest[0],rest[1],rest[2],deformed[0],deformed[1],deformed[2])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![edge_stretch])
        .run(tauri::generate_context!())
        .expect("Vigil Studio failed to start");
}
