/* SPDX-License-Identifier: MIT */

vswork_artcraft::document!();

type Editor = MaterialCraftApp;

fn load(app: &mut Editor, name: &str, bytes: Vec<u8>) -> Result<(), String> {
	materialcraft_engine::file_cmds::open_bytes(&mut app.session, &bytes, Some(name.to_string()))
		.map_err(|e| e.to_string())?;
	app.ui.frame_all = true;
	Ok(())
}

fn encode(app: &mut Editor, name: &str) -> Result<Vec<u8>, String> {
	let files = materialcraft_engine::file_cmds::save_files_at(&app.session, name)
		.map_err(|e| e.to_string())?;
	let bytes = files.zip().map_err(|e| e.to_string())?;
	app.session.modified = false;
	Ok(bytes)
}

fn dirty(app: &Editor) -> bool {
	app.session.modified
}
