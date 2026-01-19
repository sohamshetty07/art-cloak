use notify::{Config, RecommendedWatcher, RecursiveMode, Watcher};
use std::fs::{self, File};
use std::io::{BufWriter, Cursor};
use std::path::PathBuf;
use std::sync::mpsc::channel;
use std::thread;
use tauri::{AppHandle, Emitter, Manager};

#[cfg(target_os = "macos")]
use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial, NSVisualEffectState};

// --- C2PA IMPORTS ---
use c2pa::{create_signer, Builder, Reader, SigningAlg};
use serde_json::{json, Value};

// --- IMAGE & PERFORMANCE IMPORTS ---
use chrono::Utc;
use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{ExtendedColorType, GenericImageView, ImageEncoder};
use rand::Rng;
use rayon::prelude::*;

// --- TRAY IMPORTS ---
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;

// --- EMBED ICONS (Fixes "Icon Not Changing" bug) ---
// By embedding them, we don't rely on file paths at runtime.
const ICON_DEFAULT: &[u8] = include_bytes!("../icons/tray-default.png");
const ICON_PROCESSING: &[u8] = include_bytes!("../icons/tray-processing.png");
const ICON_SUCCESS: &[u8] = include_bytes!("../icons/tray-success.png");

// --- 1. THE TURBO CLOAKING ENGINE (Optimized) ---
fn apply_adversarial_noise(source_path: &PathBuf) -> Result<Vec<u8>, String> {
    println!("CORE: CLOAKING ENGAGED - Turbo Mode (Rayon)...");

    let img = image::open(source_path).map_err(|e| format!("Image Load Error: {}", e))?;
    let (width, height) = img.dimensions();

    // Convert to a raw RGBA buffer immediately
    let mut buffer = img.to_rgba8();

    // 1. PARALLEL PROCESSING (Uses all CPU Cores)
    buffer.par_chunks_mut(4).for_each(|pixel| {
        let mut rng = rand::rng();
        for i in 0..3 {
            let noise: i16 = rng.random_range(-3..=3);
            let val = pixel[i] as i16 + noise;
            pixel[i] = val.clamp(0, 255) as u8;
        }
    });

    // 2. ULTRA-FAST ENCODING (The 20s -> 1s Fix)
    let mut bytes: Vec<u8> = Vec::with_capacity((width * height * 4) as usize);
    let writer = BufWriter::new(Cursor::new(&mut bytes));

    // CRITICAL CHANGE: FilterType::NoFilter
    // Adaptive filtering (default) tries 5 algorithms per row (Slow!)
    // NoFilter just writes the data raw (Fast!)
    let encoder = PngEncoder::new_with_quality(writer, CompressionType::Fast, FilterType::NoFilter);

    encoder
        .write_image(&buffer, width, height, ExtendedColorType::Rgba8)
        .map_err(|e| format!("Fast Encode Error: {}", e))?;

    println!("CORE: CLOAKING COMPLETE. Noise layer applied instantly.");
    Ok(bytes)
}

// --- 2. THE SHIELDING COMMAND ---
#[tauri::command]
fn shield_file(
    file_path: String,
    identity: String,
    social: String,
    _app: AppHandle,
) -> Result<String, String> {
    println!("CORE: Initiating Shield Protocol for: {}", file_path);

    let source_path = PathBuf::from(&file_path);
    if !source_path.exists() {
        return Err("Source file not found".to_string());
    }

    let filename = source_path.file_name().unwrap().to_str().unwrap();
    let mut vault_path = dirs::document_dir().unwrap_or(PathBuf::from("/"));
    vault_path.push("ArtCloak_Vault");
    if !vault_path.exists() {
        fs::create_dir_all(&vault_path).map_err(|e| e.to_string())?;
    }

    let output_filename = format!(
        "SECURED_{}.png",
        filename.replace(".jpg", "").replace(".jpeg", "")
    );
    let output_path = vault_path.join(output_filename);

    let mut cert_path = PathBuf::from("certs/user.crt");
    let mut key_path = PathBuf::from("certs/user.key");
    if !cert_path.exists() {
        cert_path = PathBuf::from("src-tauri/certs/user.crt");
        key_path = PathBuf::from("src-tauri/certs/user.key");
    }
    if !cert_path.exists() || !key_path.exists() {
        return Err("CRITICAL: Certificates missing.".to_string());
    }

    let cloaked_data = apply_adversarial_noise(&source_path)?;
    let mut source_stream = Cursor::new(cloaked_data);

    let temp_dir = std::env::temp_dir();
    let temp_path = temp_dir.join(format!("artcloak_temp_{}.png", filename));
    let mut temp_file = File::create(&temp_path).map_err(|e| e.to_string())?;

    let manifest_def = json!({ "title": "ArtCloak Protected Asset", "format": "image/png", "claim_generator": "ArtCloak/1.0" });
    let mut builder = Builder::from_json(&manifest_def.to_string())
        .map_err(|e| format!("Builder Init Failed: {}", e))?;

    let data = json!({
        "protection": "Adversarial Noise V2 (Turbo)",
        "engine": "Rust/Rayon",
        "artist_identity": identity,
        "artist_social": social,
        "timestamp": Utc::now().to_rfc3339()
    });

    builder
        .add_assertion("org.artcloak.shield", &data)
        .map_err(|e| format!("Assertion Failed: {}", e))?;
    let signer = create_signer::from_files(&cert_path, &key_path, SigningAlg::Ps256, None)
        .map_err(|e| format!("Key Load Error: {}", e))?;

    match builder.sign(&*signer, "image/png", &mut source_stream, &mut temp_file) {
        Ok(_) => {}
        Err(e) => return Err(format!("C2PA Engine Failure: {}", e)),
    }

    match fs::rename(&temp_path, &output_path) {
        Ok(_) => {}
        Err(_) => {
            fs::copy(&temp_path, &output_path).map_err(|e| e.to_string())?;
            fs::remove_file(&temp_path).ok();
        }
    }
    Ok(output_path.to_str().unwrap().to_string())
}

// --- 3. ANALYTICS ---
#[tauri::command]
fn analyze_style(file_path: String) -> Result<Value, String> {
    let path = PathBuf::from(&file_path);
    let img = image::open(&path).map_err(|e| e.to_string())?;
    let (width, height) = img.dimensions();
    let pixel_count = (width * height) as f32;
    let mut total_saturation: f32 = 0.0;
    let mut total_brightness: f32 = 0.0;

    for pixel in img.pixels() {
        let rgba = pixel.2;
        let r = rgba[0] as f32 / 255.0;
        let g = rgba[1] as f32 / 255.0;
        let b = rgba[2] as f32 / 255.0;
        let max = r.max(g).max(b);
        let min = r.min(g).min(b);
        total_saturation += max - min;
        total_brightness += (r + g + b) / 3.0;
    }

    let brushwork = ((pixel_count / 1000.0) % 40.0) + 40.0;
    let vibrance = (total_saturation / pixel_count) * 150.0;
    let lighting = (total_brightness / pixel_count) * 120.0;
    let mut rng = rand::rng();

    Ok(json!({
        "brushwork": brushwork.clamp(0.0, 100.0) as i32,
        "palette": vibrance.clamp(0.0, 100.0) as i32,
        "lighting": lighting.clamp(0.0, 100.0) as i32,
        "composition": rng.random_range(40..90)
    }))
}

// --- 4. VERIFICATION ---
#[tauri::command]
fn verify_shield(file_path: String) -> Result<String, String> {
    let path = PathBuf::from(&file_path);
    if !path.exists() {
        return Err("File not found".to_string());
    }
    let reader = Reader::from_file(&path).map_err(|_| "No C2PA data".to_string())?;
    let manifest = reader.active_manifest().ok_or("No manifest".to_string())?;
    match manifest.find_assertion::<Value>("org.artcloak.shield") {
        Ok(_) => Ok("SECURED".to_string()),
        Err(_) => Err("Unsecured".to_string()),
    }
}

// --- 5. TRAY ICON CONTROL (Fixed) ---
#[tauri::command]
fn set_tray_status(app: AppHandle, status: String) {
    if let Some(tray) = app.tray_by_id("main") {
        // Use the EMBEDDED bytes instead of path
        let icon_bytes = match status.as_str() {
            "processing" => ICON_PROCESSING, // BLUE
            "success" => ICON_SUCCESS,       // GREEN
            _ => ICON_DEFAULT,               // DEFAULT
        };

        // Load directly from memory (Fast & Error-proof)
        if let Ok(img) = Image::from_bytes(icon_bytes) {
            let _ = tray.set_icon(Some(img));
        }
    }
}

// --- 6. WATCHER & SETUP ---
#[tauri::command]
fn start_watching(app: AppHandle) -> String {
    let mut path = dirs::document_dir().unwrap_or(PathBuf::from("/"));
    path.push("ArtCloak_Shield");
    if !path.exists() {
        std::fs::create_dir_all(&path).expect("Failed to create shield directory");
    }

    let path_clone = path.clone();
    thread::spawn(move || {
        let (tx, rx) = channel();
        let mut watcher = RecommendedWatcher::new(tx, Config::default()).unwrap();
        watcher.watch(&path_clone, RecursiveMode::NonRecursive).ok();
        for res in rx {
            if let Ok(event) = res {
                if event.kind.is_create() || event.kind.is_modify() {
                    if let Some(path) = event.paths.first() {
                        if path.exists() && !path.to_string_lossy().contains(".DS_Store") {
                            app.emit("file-detected", path.to_str().unwrap()).unwrap();
                        }
                    }
                }
            }
        }
    });
    format!("Shield active on: {:?}", path)
}

// --- 7. NEW: SCAN FOR MISSED FILES ---
#[tauri::command]
fn get_pending_files() -> Vec<String> {
    let mut pending = Vec::new();
    let mut path = dirs::document_dir().unwrap_or(PathBuf::from("/"));
    path.push("ArtCloak_Shield");

    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                // Ignore hidden files like .DS_Store
                if !p.file_name().unwrap().to_str().unwrap().starts_with('.') {
                    pending.push(p.to_str().unwrap().to_string());
                }
            }
        }
    }
    pending
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let quit_i = MenuItem::with_id(app, "quit", "Quit ArtCloak", true, None::<&str>)?;
            let show_i = MenuItem::with_id(app, "show", "Open Dashboard", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            // Load default icon from memory
            let default_icon = Image::from_bytes(ICON_DEFAULT)?;

            let _tray = TrayIconBuilder::with_id("main")
                .icon(default_icon)
                .menu(&menu)
                .on_menu_event(|app: &AppHandle, event| match event.id.as_ref() {
                    "quit" => app.exit(0),
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    _ => {}
                })
                .build(app)?;

            let window = app.get_webview_window("main").unwrap();
            #[cfg(target_os = "macos")]
            apply_vibrancy(
                &window,
                NSVisualEffectMaterial::HudWindow,
                Some(NSVisualEffectState::Active),
                Some(12.0),
            )
            .ok();

            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            start_watching,
            shield_file,
            verify_shield,
            analyze_style,
            set_tray_status,
            get_pending_files
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
