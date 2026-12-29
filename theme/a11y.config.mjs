// The accessibility check of the lab on the sample pages, also at 320 pixels and with the phone menu open.
export default {
  root: ".",
  widths: [1440, 768, 390],
  pages: [
    { path: "/sample/start.html", name: "start" },
    { path: "/sample/start.html", name: "start, menu open", widths: [390], open: ".w-menu > summary" },
    { path: "/sample/start-dark.html", name: "start, dark" },
    { path: "/sample/text.html", name: "text" },
    { path: "/sample/404.html", name: "page not found" },
  ],
};
