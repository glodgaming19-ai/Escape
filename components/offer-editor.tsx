"use client";
import { useEffect, useState } from "react";
import { Carousel } from "./ui";
import { StatusPill } from "./status-pill";
import {
  eligibleOffers,
  slideshowDefaults,
  type Offer,
  type Slideshow,
} from "../lib/slideshow";
const blank: Offer = {
  title: "",
  text: "",
  image: "/hero.webp",
  button: "Book now",
  href: "/book",
  active: false,
};
const fields = [
  ["title", "Headline"],
  ["text", "Description"],
  ["image", "Desktop banner URL"],
  ["mobile", "Mobile banner URL"],
  ["button", "Button label"],
  ["href", "Page destination"],
] as const;
const toggles = [
  ["autoplay", "Autoplay"],
  ["loop", "Loop"],
  ["progress", "Progress bar"],
  ["arrows", "Navigation arrows"],
  ["indicators", "Slide indicators"],
  ["home", "Show on homepage"],
  ["offers", "Show on Offers page"],
] as const;
const instant = (value: string) =>
  value ? new Date(value + ":00+05:30").toISOString() : undefined;
const localDate = (value?: string) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(Date.parse(value) + 330 * 60000).toISOString().slice(0, 16)
    : "";
const imagePath = (value?: string) =>
  value &&
  (/^\/(?!\/)[a-z0-9?&=._#%/-]+$/i.test(value) ||
    /^https:\/\/[^/@]+\/storage\/v1\/object\/public\/arena-banners\/[a-z0-9_./%-]+$/i.test(
      value,
    ))
    ? value
    : "/hero.webp";

export function OfferEditor({
  initial,
  initialSettings,
  upload,
  busy,
  save,
}: {
  initial: Offer[];
  initialSettings?: Slideshow;
  upload: string;
  busy: boolean;
  save: (rows: Offer[], config: Slideshow) => Promise<boolean>;
}) {
  const [rows, setRows] = useState(initial);
  const [config, setConfig] = useState({
    ...slideshowDefaults,
    ...initialSettings,
  });
  const [saved, setSaved] = useState(() =>
    JSON.stringify([initial, { ...slideshowDefaults, ...initialSettings }]),
  );
  const [selected, setSelected] = useState(0);
  const [preview, setPreview] = useState<"single" | "home" | "offers">(
    "single",
  );
  const [mobile, setMobile] = useState(false);
  const [error, setError] = useState("");
  const row = rows[selected];
  const dirty = saved !== JSON.stringify([rows, config]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const update = (patch: Partial<Offer>) =>
    setRows((list) =>
      list.map((item, i) => (i === selected ? { ...item, ...patch } : item)),
    );
  function add(item: Offer) {
    setRows([...rows, item]);
    setSelected(rows.length);
  }
  function move(direction: number) {
    const target = selected + direction;
    if (target < 0 || target >= rows.length) return;
    const sorted = [...rows];
    [sorted[selected], sorted[target]] = [sorted[target], sorted[selected]];
    setRows(sorted);
    setSelected(target);
  }
  const slides = (
    preview === "single"
      ? row
        ? [row]
        : []
      : config[preview]
        ? eligibleOffers(rows, preview, Date.now())
        : []
  ).map((offer) => ({
    ...offer,
    image: imagePath(mobile ? offer.mobile || offer.image : offer.image),
    mobile: undefined,
  }));
  return (
    <form
      className="panel slideshow-editor stack"
      onSubmit={async (event) => {
        event.preventDefault();
        const invalid = rows.findIndex(
          (offer) =>
            !offer.title.trim() ||
            !offer.text.trim() ||
            !offer.button.trim() ||
            !offer.href ||
            imagePath(offer.image) !== offer.image ||
            Boolean(offer.mobile && imagePath(offer.mobile) !== offer.mobile) ||
            Boolean(
              offer.start &&
              offer.end &&
              Date.parse(offer.start) >= Date.parse(offer.end),
            ),
        );
        if (invalid >= 0) {
          setSelected(invalid);
          setError(
            "Check the required details, banner URLs and schedule for slide " +
              (invalid + 1) +
              ".",
          );
          return;
        }
        setError("");
        const normalized = rows.map((offer) => ({
          ...offer,
          mobile: offer.mobile || undefined,
        }));
        if (await save(normalized, config)) {
          setRows(normalized);
          setSaved(JSON.stringify([normalized, config]));
        }
      }}
    >
      <header className="section-row">
        <div>
          <h3>Promotional slideshow</h3>
          <p role="status">{dirty ? "Unsaved changes" : "Settings saved"}</p>
        </div>
        <button className="button" disabled={busy || !dirty}>
          Save slideshow
        </button>
      </header>
      <details open>
        <summary>Global playback settings</summary>
        <div className="custom-grid">
          <label>
            Default slide duration (seconds)
            <input
              type="number"
              min="3"
              max="30"
              step="0.1"
              value={config.seconds}
              onChange={(e) =>
                setConfig({ ...config, seconds: e.target.valueAsNumber })
              }
              required
            />
          </label>
          <label>
            Transition duration (milliseconds)
            <input
              type="number"
              min="150"
              max="1500"
              value={config.transitionMs}
              onChange={(e) =>
                setConfig({ ...config, transitionMs: e.target.valueAsNumber })
              }
              required
            />
          </label>
          <label>
            Transition
            <select
              value={config.transition}
              onChange={(e) =>
                setConfig({
                  ...config,
                  transition: e.target.value as Slideshow["transition"],
                })
              }
            >
              <option value="fade">Crossfade</option>
              <option value="slide">Horizontal slide</option>
              <option value="none">Instant</option>
            </select>
          </label>
          <label>
            Starting slide
            <select
              value={rows.findIndex((offer) => offer.featured)}
              onChange={(e) =>
                setRows(
                  rows.map((offer, i) => ({
                    ...offer,
                    featured: i === Number(e.target.value),
                  })),
                )
              }
            >
              <option value={-1}>First eligible slide</option>
              {rows.map((offer, i) => (
                <option key={i} value={i}>
                  {offer.title || "New slide"}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="actions">
          {toggles.map(([key, label]) => (
            <label className="check" key={key}>
              <input
                type="checkbox"
                checked={config[key]}
                onChange={(e) =>
                  setConfig({ ...config, [key]: e.target.checked })
                }
              />
              {label}
            </label>
          ))}
        </div>
        <button
          type="button"
          className="button secondary"
          onClick={() => setConfig({ ...slideshowDefaults })}
        >
          Reset global settings
        </button>
      </details>
      <div className="slideshow-management">
        <section aria-label="Slide display order">
          <button
            type="button"
            className="button secondary"
            disabled={rows.length >= 40}
            onClick={() => add({ ...blank })}
          >
            Add Slide
          </button>
          <ol className="slideshow-list">
            {rows.map((item, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="slide-editor-item"
                  aria-pressed={selected === i}
                  onClick={() => setSelected(i)}
                >
                  <img
                    src={imagePath(item.image)}
                    alt=""
                    width={88}
                    height={48}
                    loading="lazy"
                  />
                  <span>
                    <strong>
                      {i + 1}. {item.title || "New slide"}
                    </strong>
                    <small>
                      {item.seconds ?? config.seconds}s
                      {item.featured ? " · Default" : ""}
                    </small>
                    {item.start && (
                      <small>
                        From {localDate(item.start).replace("T", " ")} IST
                      </small>
                    )}
                    {item.end && (
                      <small>
                        Until {localDate(item.end).replace("T", " ")} IST
                      </small>
                    )}
                  </span>
                  <StatusPill
                    value={
                      item.archived
                        ? "archived"
                        : item.active
                          ? "active"
                          : "inactive"
                    }
                  />
                </button>
              </li>
            ))}
          </ol>
        </section>
        {row && (
          <section className="stack" aria-label="Edit selected offer">
            <div className="actions">
              <button
                type="button"
                className="button secondary"
                disabled={!selected}
                onClick={() => move(-1)}
              >
                Move up
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={selected === rows.length - 1}
                onClick={() => move(1)}
              >
                Move down
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={rows.length >= 40}
                onClick={() =>
                  add({
                    ...row,
                    title: row.title + " (copy)",
                    active: false,
                    archived: false,
                    featured: false,
                  })
                }
              >
                Duplicate
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() =>
                  update(
                    row.archived
                      ? { archived: false }
                      : { archived: true, active: false, featured: false },
                  )
                }
              >
                {row.archived ? "Restore" : "Archive"}
              </button>
              <button
                type="button"
                className="button danger"
                onClick={() => {
                  if (!confirm("Delete this slide when you save?")) return;
                  setRows(rows.filter((_, i) => i !== selected));
                  setSelected(Math.max(0, Math.min(selected, rows.length - 2)));
                }}
              >
                Delete
              </button>
            </div>
            <div className="custom-grid">
              {fields.map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    value={row[key] ?? ""}
                    onChange={(e) => update({ [key]: e.target.value })}
                  />
                </label>
              ))}
              <label>
                Starts (IST)
                <input
                  type="datetime-local"
                  value={localDate(row.start)}
                  onChange={(e) => update({ start: instant(e.target.value) })}
                />
              </label>
              <label>
                Ends (IST)
                <input
                  type="datetime-local"
                  value={localDate(row.end)}
                  onChange={(e) => update({ end: instant(e.target.value) })}
                />
              </label>
              <label>
                Override duration (seconds)
                <input
                  type="number"
                  min="3"
                  max="30"
                  step="0.1"
                  placeholder={String(config.seconds)}
                  value={row.seconds ?? ""}
                  onChange={(e) =>
                    update({
                      seconds: e.target.value
                        ? e.target.valueAsNumber
                        : undefined,
                    })
                  }
                />
              </label>
            </div>
            <div className="actions">
              <label className="check">
                <input
                  type="checkbox"
                  checked={row.active}
                  disabled={row.archived}
                  onChange={(e) => update({ active: e.target.checked })}
                />
                Active
              </label>
              {(["home", "offers"] as const).map((key) => (
                <label className="check" key={key}>
                  <input
                    type="checkbox"
                    checked={row[key] !== false}
                    onChange={(e) => update({ [key]: e.target.checked })}
                  />
                  {key === "home" ? "Homepage" : "Offers page"}
                </label>
              ))}
              {upload && (
                <>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => update({ image: upload })}
                  >
                    Use desktop upload
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => update({ mobile: upload })}
                  >
                    Use mobile upload
                  </button>
                </>
              )}
            </div>
          </section>
        )}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <section>
        <h3>Customer preview</h3>
        <div className="actions">
          <label>
            Preview slides
            <select
              value={preview}
              onChange={(e) => setPreview(e.target.value as typeof preview)}
            >
              <option value="single">Selected slide</option>
              <option value="home">Homepage slideshow</option>
              <option value="offers">Offers page slideshow</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={mobile}
              onChange={(e) => setMobile(e.target.checked)}
            />
            Mobile preview
          </label>
        </div>
        <div className={mobile ? "slideshow-mobile-preview" : undefined}>
          {slides.length ? (
            <Carousel
              key={JSON.stringify(slides)}
              slides={slides}
              config={config}
              preview
            />
          ) : (
            <p>No eligible slides for this preview.</p>
          )}
        </div>
      </section>
    </form>
  );
}
