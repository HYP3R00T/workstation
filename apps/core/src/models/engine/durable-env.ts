// The one place Core imports "@earendil-works/pi-durable/env/node". Everything else imports this file, so a change in that package is fixed here.
export { FileError } from "@earendil-works/pi-durable/env";
export * from "@earendil-works/pi-durable/env/node";
