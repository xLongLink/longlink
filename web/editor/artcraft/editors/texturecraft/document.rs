/* SPDX-License-Identifier: MIT */

vswork_artcraft::document!();

type Editor = TextureCraftApp;

#[wasm_bindgen]
pub fn bake_studio() -> Vec<u8> {
	texturecraft_ui_egui::ibl::bake_studio()
}

fn load(app: &mut Editor, name: &str, bytes: Vec<u8>) -> Result<(), String> {
	texturecraft_ui_egui::web_files::load(app, name, bytes);
	if !app.session.project_open {
		return Err("Could not open texture project".into());
	}
	Ok(())
}

fn encode(app: &mut Editor, _name: &str) -> Result<Vec<u8>, String> {
	let bytes = app.session.to_project_bytes().map_err(|e| e.to_string())?;
	app.session.modified = false;
	Ok(bytes)
}

fn dirty(app: &Editor) -> bool {
	app.session.modified
}
