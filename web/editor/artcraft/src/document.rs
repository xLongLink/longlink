/* SPDX-License-Identifier: MIT */

#[macro_export]
macro_rules! document {
	() => {
		use wasm_bindgen::prelude::wasm_bindgen;

		thread_local! {
			static RUNNER: eframe::WebRunner = eframe::WebRunner::new();
			static INITIAL_VIEW: std::cell::Cell<Option<eframe::egui::Context>> = const { std::cell::Cell::new(None) };
		}

		#[wasm_bindgen]
		pub fn document_ready() -> bool {
			RUNNER.with(|runner| runner.app_mut::<Editor>().is_some())
		}

		#[wasm_bindgen]
		pub fn document_open(name: &str, bytes: Vec<u8>) -> Result<(), String> {
			RUNNER.with(|runner| {
				let mut app = runner.app_mut::<Editor>().ok_or("Editor unavailable")?;
				load(&mut app, name, bytes)?;
				if let Some(ctx) = INITIAL_VIEW.take() {
					ctx.request_repaint();
				}
				Ok(())
			})
		}

		#[wasm_bindgen]
		pub fn document_save(name: &str) -> Result<Vec<u8>, String> {
			RUNNER.with(|runner| {
				let mut app = runner.app_mut::<Editor>().ok_or("Editor unavailable")?;
				encode(&mut app, name)
			})
		}

		#[wasm_bindgen]
		pub fn document_dirty() -> bool {
			RUNNER.with(|runner| runner.app_mut::<Editor>().is_some_and(|app| dirty(&app)))
		}

		#[wasm_bindgen]
		pub fn document_close() {
			RUNNER.with(eframe::WebRunner::destroy);
		}
	};
}
