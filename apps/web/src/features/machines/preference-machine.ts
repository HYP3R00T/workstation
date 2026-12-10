// Which machine the machine pages of Preferences edit. Chosen on any of them, it stays for the others and across
// reloads, kept in this browser.
import { useCallback, useState } from "react";
import { knownMachines, LOCAL_MACHINE, type Machine } from "./machines.ts";

const KEY = "workstation.preferences.machine";

function stored(): Machine {
  const id = localStorage.getItem(KEY);
  return knownMachines().find((machine) => machine.id === id) ?? LOCAL_MACHINE;
}

export function usePreferenceMachine(): [Machine, (machine: Machine) => void] {
  const [machine, setMachine] = useState(stored);
  const choose = useCallback((next: Machine) => {
    setMachine(next);
    localStorage.setItem(KEY, next.id);
  }, []);
  return [machine, choose];
}
