import { type CSSProperties, useEffect, useState } from "react";
import { add, books } from "./shelf";

const bar = (overflow: string): CSSProperties => ({ display: "flex", width: 200, overflow });
const wide: CSSProperties = { flex: "none", width: 150, height: 44 };

export function Shelf({ title }: { title: string }) {
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(books().slice());
  const [news, setNews] = useState("no news");
  const [place, setPlace] = useState(location.hash);
  const [tapped, setTapped] = useState("");
  useEffect(() => {
    const go = () => setPlace(location.hash);
    addEventListener("hashchange", go);
    fetch("https://news.example/today").then((r) => r.json()).then((n) => setNews(n.text), () => setNews("offline"));
    return () => removeEventListener("hashchange", go);
  }, []);
  return (
    <main>
      <h1>{title}</h1>
      <p data-testid="place">{place || "home"}</p>
      <p data-testid="news">{news}</p>
      <p data-testid="today">{new Date().toISOString().slice(0, 10)}</p>
      <label>Name <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setName("")} /></label>
      <label>Kind <select><option>Novel</option><option>Atlas</option></select></label>
      {/* As after a call to a server: the book appears a little later. */}
      <button aria-pressed={open} onClick={() => { add(name); localStorage.setItem("last", name); setOpen(true); setTimeout(() => setAll(books().slice()), 300); }}>Add</button>
      <button onClick={() => { throw new Error("the shelf fell"); }}>Shake</button>
      <ul>{all.map((b) => <li key={b}>{b}: 1&nbsp;200,5 g</li>)}</ul>
      <div data-testid="map" style={{ width: 200, height: 100, background: "#ddd" }} onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTapped(`${e.pointerType} ${Math.round(e.clientX - r.left)},${Math.round(e.clientY - r.top)}${e.shiftKey ? " shift" : ""}`); }} />
      <p data-testid="tapped">{tapped}</p>
      <div data-testid="scrolls" style={bar("auto")}><button style={wide}>One</button><button style={wide}>Two</button></div>
      <div data-testid="cut" style={bar("hidden")}><button style={wide}>Three</button><button style={{ ...wide, height: 20 }}>Four</button></div>
      <div data-testid="covered" style={{ position: "relative" }}><button style={wide}>Five</button><div style={{ position: "absolute", inset: 0, background: "#fff" }} /></div>
      <div data-testid="stacked"><button style={{ ...wide, display: "block" }}>Six</button><button style={{ ...wide, display: "block" }}>Seven</button></div>
      <p style={{ marginTop: 2000 }} data-testid="end">The end</p>
    </main>
  );
}
