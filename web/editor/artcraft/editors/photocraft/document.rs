/* SPDX-License-Identifier: MIT */

vswork_artcraft::document!();

type Editor = WebShell;

fn load(app: &mut Editor, name: &str, bytes: Vec<u8>) -> Result<(), String> {
	app.app.open_bytes(name, &bytes)?;
	Ok(())
}

fn encode(app: &mut Editor, name: &str) -> Result<Vec<u8>, String> {
	app.app.save_as(Some(name.to_string()))?;
	OUTPUT.take().ok_or_else(|| "No image returned".into())
}

fn dirty(app: &Editor) -> bool {
	app.app.has_unsaved_work()
}
