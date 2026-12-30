/* SPDX-License-Identifier: MIT */

// Expand in the editor's web crate so each runner uses its upstream eframe revision.
#[macro_export]
macro_rules! dispose_on_close {
	($canvas:expr, $runner:expr) => {{
		use eframe::wasm_bindgen::JsCast as _;
		let runner = $runner.clone();
		let stop = eframe::wasm_bindgen::closure::Closure::once_into_js(move || runner.destroy());
		let _ = $canvas.add_event_listener_with_callback("openwork:dispose", stop.unchecked_ref());
	}};
}

mod document;
