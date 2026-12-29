// The installer at an address that is short to type. It is the repository's own file, so there is one copy to look after.

import script from "../../../scripts/install.sh?raw";

export const GET = () =>
  new Response(script, {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
