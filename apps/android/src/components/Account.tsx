// The menu of Home: which computer this is, and signing out.
import { useState } from "react";
import { Appbar, Button, Dialog, Menu, Portal, Text } from "react-native-paper";
import { hostOf } from "@/lib/address";
import { call, forgetServer, server } from "@/lib/server";

/** Which computer this is, and the way to leave it. */
export function Account() {
  const at = server.use();
  const [open, setOpen] = useState(false);
  const [asks, setAsks] = useState(false);
  const leave = async () => {
    // Core ends the sign-in. When it cannot be reached, it still ends here, and the computer can end it later.
    await call("POST", "/api/logout");
    forgetServer("This phone is signed out.");
  };
  return (
    <>
      <Menu
        visible={open}
        onDismiss={() => setOpen(false)}
        anchorPosition="bottom"
        anchor={
          <Appbar.Action
            icon="dots-vertical"
            accessibilityLabel="More"
            onPress={() => setOpen(true)}
          />
        }
      >
        <Menu.Item
          leadingIcon="logout"
          title="Sign out"
          onPress={() => {
            setOpen(false);
            setAsks(true);
          }}
        />
      </Menu>
      <Portal>
        <Dialog visible={asks} onDismiss={() => setAsks(false)}>
          <Dialog.Title>Sign out?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              This phone leaves {at === undefined ? "" : hostOf(at.origin)}. To
              come back, you allow it on the computer again.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setAsks(false)}>Cancel</Button>
            <Button onPress={() => void leave()}>Sign out</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </>
  );
}
