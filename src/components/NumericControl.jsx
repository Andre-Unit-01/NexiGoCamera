import { useEffect, useState } from "react";

// Keep editable text separate from the numeric value until the user commits it.
function NumericControl({ label, value, minimum, maximum, step, onCommit, onInvalid }) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const number = Number(draft);
    const stepPosition = (number - minimum) / step;
    if (
      draft.trim().length === 0 ||
      !Number.isFinite(number) ||
      number < minimum ||
      number > maximum ||
      (step > 0 && !Number.isInteger(stepPosition))
    ) {
      setDraft(String(value));
      onInvalid(label, minimum, maximum, step);
      return;
    }
    onCommit(number);
  };

  return (
    <input
      className="numeric-control"
      type="number"
      aria-label={`${label} value`}
      min={minimum}
      max={maximum}
      step={step}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === "Escape") setDraft(String(value));
      }}
    />
  );
}

export default NumericControl;
