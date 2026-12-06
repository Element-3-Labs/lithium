import {
  Action,
  ActionPanel,
  Alert,
  confirmAlert,
  Form,
  Icon,
  Keyboard,
  List,
  PopToRootType,
  showHUD,
  showToast,
  Toast,
  useNavigation,
} from "@raycast/api";
import type { Command, IconName } from "@lithium/core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { explain } from "./servers";

/** The catalog's icons, as Raycast draws them. */
export const ICONS: Record<IconName, Icon> = {
  play: Icon.Play,
  pause: Icon.Pause,
  next: Icon.Forward,
  previous: Icon.Rewind,
  shuffle: Icon.Shuffle,
  repeat: Icon.Repeat,
  louder: Icon.SpeakerHigh,
  softer: Icon.SpeakerLow,
  stop: Icon.Stop,
  queue: Icon.List,
  clear: Icon.XMarkCircle,
  devices: Icon.Devices,
  download: Icon.Download,
  request: Icon.Envelope,
  jobs: Icon.Gear,
  gauge: Icon.Gauge,
  library: Icon.Folder,
  wanted: Icon.Binoculars,
  movie: Icon.FilmStrip,
  show: Icon.Monitor,
  music: Icon.Music,
  check: Icon.CheckCircle,
  refuse: Icon.XMarkCircle,
  remove: Icon.Trash,
  top: Icon.ArrowUp,
  refresh: Icon.ArrowClockwise,
  continue: Icon.Clock,
  recent: Icon.Stars,
  open: Icon.ArrowNe,
  add: Icon.Plus,
};

type Props = {
  title: string;
  /** The list, for what's typed (`searches`: the list depends on it; otherwise Raycast filters it). */
  load: (query: string) => Promise<Command[]>;
  searches?: boolean;
  /** Asked again this often (ms). */
  live?: number;
  placeholder?: string;
  /** A run here closes Raycast with its answer (the top of "Control Lithium"). */
  closeOnRun?: boolean;
  /** Set when pushed from another list: called after a run here, once back there. */
  onChanged?: () => void;
  /** Actions offered on every row (and when the list is empty). */
  common?: ReactNode;
  /** What to show when the list is empty and not loading. */
  empty?: { title: string; description?: string };
  /** Rows (by id prefix) that always pass Raycast's filter: found for what's typed. */
  found?: (command: Command) => boolean;
};

/** A catalog list: the same rows, groups and actions as the app's command palette. */
export function CatalogList({
  title,
  load,
  searches,
  live,
  placeholder,
  closeOnRun,
  onChanged,
  common,
  empty,
  found,
}: Props) {
  const { pop } = useNavigation();
  const [rows, setRows] = useState<Command[] | null>(null);
  const [query, setQuery] = useState("");
  const [tick, setTick] = useState(0);
  const latest = useRef(load);
  latest.current = load;
  const reload = () => setTick((t) => t + 1);

  // Only the latest answer counts; typing waits for a pause.
  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () =>
        latest.current(query).then(
          (list) => current && setRows(list),
          (e) => {
            if (!current) return;
            setRows((old) => old ?? []);
            void showToast({ style: Toast.Style.Failure, title: "Lithium", message: explain(e) });
          },
        ),
      query ? 300 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, tick]);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(reload, live);
    return () => clearInterval(timer);
  }, [live]);

  /** After a run: back to the list it came from (asked again), or this list again, or Raycast closes. */
  function after() {
    if (onChanged && !live) {
      pop();
      onChanged();
    } else reload();
  }

  /** Runs a command: `closed` when Raycast closed after it (it acts on what plays), `done`, or `failed`. */
  async function run(command: Command, answer?: string): Promise<"closed" | "done" | "failed"> {
    if (command.confirm) {
      const sure = await confirmAlert({
        title: command.confirm,
        primaryAction: {
          title: command.label,
          style: command.danger ? Alert.ActionStyle.Destructive : Alert.ActionStyle.Default,
        },
      });
      if (!sure) return "failed";
    }
    const toast = await showToast({ style: Toast.Style.Animated, title: command.label });
    try {
      const message = await command.run!(answer);
      if (closeOnRun || command.closes) {
        await toast.hide();
        // Closed, and back at the top for next time.
        await showHUD(message, { popToRootType: PopToRootType.Immediate });
        return "closed";
      }
      toast.style = Toast.Style.Success;
      toast.title = message;
      return "done";
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = command.label;
      toast.message = explain(e);
      return "failed";
    }
  }

  const groups = [...new Set((rows ?? []).map((r) => r.group))];
  const refresh = (
    <Action title="Refresh" icon={Icon.ArrowClockwise} shortcut={Keyboard.Shortcut.Common.Refresh} onAction={reload} />
  );
  return (
    <List
      isLoading={rows === null}
      navigationTitle={title}
      searchBarPlaceholder={placeholder ?? `Filter ${title.toLowerCase()}`}
      filtering={!searches}
      onSearchTextChange={searches || found ? setQuery : undefined}
      throttle={!!searches}
    >
      {rows?.length === 0 && empty && (
        <List.EmptyView
          title={empty.title}
          description={empty.description}
          actions={
            <ActionPanel>
              {refresh}
              {common}
            </ActionPanel>
          }
        />
      )}
      {groups.map((group) => (
        <List.Section key={group} title={group || undefined}>
          {rows!
            .filter((r) => r.group === group)
            .map((c) => (
              <List.Item
                key={c.id}
                title={c.label}
                subtitle={c.hint}
                keywords={found?.(c) && query ? [query] : undefined}
                accessories={c.detail ? [{ text: c.detail }] : undefined}
                icon={c.icon ? ICONS[c.icon] : Icon.Dot}
                actions={
                  <ActionPanel>
                    {c.open && (
                      <Action.Push
                        title="Open"
                        icon={Icon.ChevronRight}
                        target={
                          <CatalogList
                            title={c.label}
                            load={(q) => c.open!(q)}
                            searches={c.searches}
                            live={c.live}
                            placeholder={c.searches ? c.hint : undefined}
                            onChanged={reload}
                            empty={{ title: "Nothing here" }}
                          />
                        }
                      />
                    )}
                    {c.run && c.ask && (
                      <Action.Push
                        title={c.label}
                        icon={c.icon ? ICONS[c.icon] : Icon.Pencil}
                        target={
                          <AskForm
                            command={c}
                            onSubmit={async (answer) => {
                              if ((await run(c, answer)) === "done") {
                                pop();
                                after();
                              }
                            }}
                          />
                        }
                      />
                    )}
                    {c.run && !c.ask && (
                      <Action
                        title={c.label}
                        icon={c.icon ? ICONS[c.icon] : Icon.Play}
                        style={c.danger ? Action.Style.Destructive : Action.Style.Regular}
                        onAction={async () => {
                          if ((await run(c)) === "done") after();
                        }}
                      />
                    )}
                    {!c.open && !c.run && (
                      <Action.CopyToClipboard
                        title="Copy"
                        content={[c.label, c.hint, c.detail].filter(Boolean).join(" · ")}
                      />
                    )}
                    <ActionPanel.Section>
                      {refresh}
                      {common}
                    </ActionPanel.Section>
                  </ActionPanel>
                }
              />
            ))}
        </List.Section>
      ))}
    </List>
  );
}

/** A command's question (a reason), then the command. */
function AskForm({ command, onSubmit }: { command: Command; onSubmit: (answer: string) => Promise<void> }) {
  const ask = command.ask!;
  return (
    <Form
      navigationTitle={command.label}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title={command.label.replace(/…$/, "")}
            onSubmit={(values: { answer: string }) => {
              if (!values.answer.trim() && !ask.optional) return;
              void onSubmit(values.answer.trim());
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextArea id="answer" title={ask.label} placeholder={ask.placeholder} />
    </Form>
  );
}
