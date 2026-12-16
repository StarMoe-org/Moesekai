export * from "./locales";
export * from "./format";
// "./messages" is deliberately not re-exported: it statically imports all five
// catalogs. Client code loads catalogs through "./catalog"; server code may
// import "@/lib/i18n/messages" directly.
export * from "./characters";
