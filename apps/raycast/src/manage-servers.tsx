import {
  Action,
  ActionPanel,
  Alert,
  confirmAlert,
  Form,
  Icon,
  List,
  showToast,
  Toast,
  useNavigation,
  Keyboard,
} from "@raycast/api";
import { useEffect, useState } from "react";
import { checkServer, explain, type SavedServer, savedServers, saveServers } from "./servers";

/** The servers Raycast reaches, each with its own API token. The first one finds your open apps. */
export default function ManageServers() {
  const [list, setList] = useState<SavedServer[] | null>(null);
  const load = () => savedServers().then(setList);
  useEffect(() => void load(), []);
  const add = (
    <Action.Push
      title="Add Server"
      icon={Icon.Plus}
      shortcut={Keyboard.Shortcut.Common.New}
      target={<ServerForm onSaved={load} />}
    />
  );
  return (
    <List isLoading={!list} navigationTitle="Lithium Servers">
      <List.EmptyView
        icon={Icon.HardDrive}
        title="No server yet"
        description="Add your Lithium server with an API token from Settings → Agents & API."
        actions={<ActionPanel>{add}</ActionPanel>}
      />
      {list?.map((server, i) => (
        <List.Item
          key={server.key}
          title={server.name}
          subtitle={server.url}
          icon={Icon.HardDrive}
          accessories={i === 0 ? [{ tag: "Finds your apps" }] : undefined}
          actions={
            <ActionPanel>
              <Action.Push
                title="Change Token or Address"
                icon={Icon.Pencil}
                target={<ServerForm server={server} onSaved={load} />}
              />
              {i > 0 && (
                <Action
                  title="Find Apps Through This One"
                  icon={Icon.ArrowUp}
                  onAction={async () => {
                    await saveServers([server, ...list.filter((s) => s.key !== server.key)]);
                    await load();
                  }}
                />
              )}
              {add}
              <Action
                title="Remove"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                shortcut={{ modifiers: ["ctrl"], key: "x" }}
                onAction={async () => {
                  const sure = await confirmAlert({
                    title: `Remove ${server.name}?`,
                    message: "Its token is forgotten here; revoke it in Lithium too.",
                    primaryAction: { title: "Remove", style: Alert.ActionStyle.Destructive },
                  });
                  if (!sure) return;
                  await saveServers(list.filter((s) => s.key !== server.key));
                  await load();
                }}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

function ServerForm({ server, onSaved }: { server?: SavedServer; onSaved: () => void }) {
  const { pop } = useNavigation();
  const [busy, setBusy] = useState(false);
  return (
    <Form
      isLoading={busy}
      navigationTitle={server ? server.name : "Add Server"}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save"
            onSubmit={async (values: { url: string; token: string }) => {
              setBusy(true);
              try {
                const checked = await checkServer(values.url, values.token || server?.token || "");
                const list = await savedServers();
                const others = list.filter((s) => s.key !== checked.key && s.key !== server?.key);
                const at = server ? list.findIndex((s) => s.key === server.key) : -1;
                await saveServers(
                  at >= 0 ? [...others.slice(0, at), checked, ...others.slice(at)] : [...others, checked],
                );
                await showToast({ style: Toast.Style.Success, title: `${checked.name} is ready` });
                onSaved();
                pop();
              } catch (e) {
                await showToast({ style: Toast.Style.Failure, title: "Couldn't add it", message: explain(e) });
              } finally {
                setBusy(false);
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextField id="url" title="Address" placeholder="http://192.168.1.10:8730" defaultValue={server?.url} />
      <Form.PasswordField id="token" title="API Token" placeholder={server ? "Leave empty to keep it" : "lit_…"} />
      <Form.Description text="Make a token in Lithium: Settings → Agents & API. “Everyday use” controls your apps; on a server you run, “Run the server” also manages its downloads, requests and jobs." />
    </Form>
  );
}
