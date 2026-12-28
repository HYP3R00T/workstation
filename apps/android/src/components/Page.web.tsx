export const Page = ({ origin, path }: { origin: string; path: string }) => (
  <iframe
    title="Workstation"
    src={origin + path}
    style={{ flex: 1, border: 0 }}
  />
);
