/* SPDX-License-Identifier: MIT */

vswork_artcraft::document!();

type Editor = crate::app::App;

fn load(app: &mut Editor, name: &str, bytes: Vec<u8>) -> Result<(), String> {
	anicraft_engine::vfs::put(std::path::Path::new(name), bytes).map_err(|e| e.to_string())?;
	app.perform_here("file.open", serde_json::json!({"path":name}))
		.ok_or("Could not open animation")?;
	Ok(())
}

fn encode(app: &mut Editor, _name: &str) -> Result<Vec<u8>, String> {
	let data = anicraft_engine::format::to_json(&app.s.doc).map_err(|e| e.to_string())?;
	app.s.mark_saved();
	Ok(data.into_bytes())
}

fn dirty(app: &Editor) -> bool {
	app.s.is_dirty()
}
