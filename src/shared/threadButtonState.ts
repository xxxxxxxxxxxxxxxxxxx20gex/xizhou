// Keep native click and keyboard blocking without dimming otherwise available controls.
const locked = { disabled: true, "data-switch-lock": "" };
const unavailable = { disabled: true };
const enabled = { disabled: false };

export function threadButtonState(switching: boolean | undefined, disabled = false) {
  return disabled ? unavailable : switching ? locked : enabled;
}
