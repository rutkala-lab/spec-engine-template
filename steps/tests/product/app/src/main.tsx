import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { Shelf } from "./Shelf";

createRoot(document.getElementById("root")!).render(createElement(Shelf, { title: "Shelf" }));
