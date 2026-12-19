import NumericControl from "./NumericControl.jsx";

const CONTROL_SECTIONS = [
  {
    title: "Picture",
    sliders: [
      ["brightness", "Brightness"],
      ["contrast", "Contrast"],
      ["saturation", "Saturation"],
      ["hue", "Hue"],
      ["sharpness", "Sharpness"],
      ["gamma", "Gamma"],
      ["backlight_compensation", "Backlight compensation"],
    ],
  },
  {
    title: "White balance",
    toggles: [["white_balance_automatic", "Auto white balance"]],
    sliders: [["white_balance_temperature", "Color temperature (K)"]],
  },
  {
    title: "Exposure & lighting",
    sliders: [["gain", "Gain"], ["exposure_time_absolute", "Exposure time"]],
    selects: [
      ["auto_exposure", "Exposure mode", [
        ["Auto", 0], ["Manual", 1], ["Shutter priority", 2], ["Aperture priority", 3],
      ]],
      ["power_line_frequency", "Flicker reduction", [
        ["Off", 0], ["50 Hz", 1], ["60 Hz", 2],
      ]],
    ],
  },
  {
    title: "Lens",
    sliders: [
      ["zoom_absolute", "Zoom (0.1× steps)"],
      ["focus_absolute", "Manual focus"],
    ],
    toggles: [["focus_automatic_continuous", "Continuous autofocus"]],
  },
  {
    title: "Framing",
    sliders: [
      ["pan_absolute", "Pan"],
      ["tilt_absolute", "Tilt"],
      ["rotate", "Roll"],
    ],
  },
];

const PREVIEW_EFFECTS = [
  ["brightness", "Preview brightness (%)", 0, 200],
  ["contrast", "Preview contrast (%)", 0, 200],
  ["saturation", "Preview saturation (%)", 0, 200],
  ["hue", "Preview hue (°)", -180, 180],
];

// Hardware controls appear only when reported by V4L2; preview effects are software-only.
function CameraSettings({
  camera,
  controls,
  previewEffects,
  profiles,
  profileName,
  onChangeControl,
  onChangeSlider,
  onCommitSlider,
  onChangePreviewEffect,
  onResetSection,
  onResetPreviewEffects,
  onProfileNameChange,
  onSavePreset,
  onLoadPreset,
  onDeletePreset,
  onRetryConnection,
  onInvalidNumeric,
}) {
  const exposureMode = controls.auto_exposure;
  const autoWhiteBalance = Boolean(controls.white_balance_automatic);

  return (
    <section className="panel adjustments-panel settings-panel">
      <h2>Adjustments</h2>
      <div className="control-list">
        {CONTROL_SECTIONS.map((section) => {
          const controlNames = [
            ...(section.sliders ?? []).map(([name]) => name),
            ...(section.toggles ?? []).map(([name]) => name),
            ...(section.selects ?? []).map(([name]) => name),
          ];
          const hasSupportedControl = controlNames.some((name) => camera?.controls[name]);
          return (
            <div className="control-section" key={section.title}>
              <div className="section-heading">
                <h3>{section.title}</h3>
                {hasSupportedControl && (
                  <button
                    className="text-button"
                    onClick={() => onResetSection(controlNames)}
                  >
                    Reset
                  </button>
                )}
              </div>
              {section.sliders?.map(([name, title]) => {
                const control = camera?.controls[name];
                if (!control || control.minimum === null || control.maximum === null) return null;
                const value = controls[name] ?? control.value;
                const disabled =
                  (name === "white_balance_temperature" && autoWhiteBalance) ||
                  (name === "exposure_time_absolute" && exposureMode === 0) ||
                  (name === "focus_absolute" && Boolean(controls.focus_automatic_continuous));

                return (
                  <label className={`slider-control ${disabled ? "disabled" : ""}`} key={name}>
                    <span>{title}</span>
                    <NumericControl
                      label={title}
                      value={Math.round(value)}
                      minimum={control.minimum}
                      maximum={control.maximum}
                      step={control.step}
                      onCommit={(nextValue) => onCommitSlider(name, nextValue)}
                      onInvalid={onInvalidNumeric}
                    />
                    <input
                      type="range"
                      min={control.minimum}
                      max={control.maximum}
                      step={control.step}
                      value={value}
                      disabled={disabled}
                      onChange={(event) => onChangeSlider(name, event.target.value)}
                      onPointerUp={(event) => onCommitSlider(name, event.currentTarget.value)}
                    />
                  </label>
                );
              })}
              {section.toggles?.map(([name, title]) => {
                if (!camera?.controls[name]) return null;
                return (
                  <label className="toggle-control" key={name}>
                    <span>{title}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(controls[name])}
                      onChange={(event) => onChangeControl(name, Number(event.target.checked))}
                    />
                  </label>
                );
              })}
              {section.selects?.map(([name, title, options]) => {
                if (!camera?.controls[name]) return null;
                return (
                  <label className="select-control" key={name}>
                    <span>{title}</span>
                    <select
                      value={controls[name] ?? camera.controls[name].value}
                      onChange={(event) => onChangeControl(name, Number(event.target.value))}
                    >
                      {options.map(([label, value]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
          );
        })}
        <div className="control-section">
          <div className="section-heading">
            <h3>Live preview effects</h3>
            <button className="text-button" onClick={onResetPreviewEffects}>Reset</button>
          </div>
          <p className="settings-help">
            These software effects change only this app's preview, not the camera hardware or other apps.
          </p>
          {PREVIEW_EFFECTS.map(([name, title, minimum, maximum]) => (
            <label className="slider-control" key={name}>
              <span>{title}</span>
              <NumericControl
                label={title}
                value={previewEffects[name]}
                minimum={minimum}
                maximum={maximum}
                step={1}
                onCommit={(nextValue) => onChangePreviewEffect(name, nextValue)}
                onInvalid={onInvalidNumeric}
              />
              <input
                type="range"
                min={minimum}
                max={maximum}
                value={previewEffects[name]}
                onChange={(event) => onChangePreviewEffect(name, event.target.value)}
              />
            </label>
          ))}
        </div>
        <div className="control-section profile-section">
          <h3>Presets</h3>
          <p className="settings-help">
            Save camera values and preview effects for later. Unsupported controls are skipped when loading.
          </p>
          <div className="preset-save-row">
            <input
              aria-label="Preset name"
              maxLength={50}
              placeholder="Preset name"
              value={profileName}
              onChange={(event) => onProfileNameChange(event.target.value)}
            />
            <button className="primary-button" onClick={onSavePreset}>Save</button>
          </div>
          {profiles.length === 0 ? (
            <p className="settings-help">No saved presets.</p>
          ) : (
            <div className="preset-list">
              {profiles.map((preset) => (
                <div className="preset-row" key={preset.name}>
                  <span>{preset.name}</span>
                  <button className="text-button" onClick={() => onLoadPreset(preset)}>Load</button>
                  <button className="text-button danger-button" onClick={() => onDeletePreset(preset.name)}>
                    Delete
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        {!camera && (
          <div className="empty-controls">
            Connect your N60 and retry to adjust camera settings.
            <button onClick={onRetryConnection}>Retry connection</button>
          </div>
        )}
      </div>
    </section>
  );
}

export default CameraSettings;

