import type { LaunchProps } from "@raycast/api";
import { run } from "./run";

export default (props: LaunchProps<{ arguments: Arguments.Ask }>) =>
  run({ type: "say", text: props.arguments.text.trim() });
