<script setup lang="ts">
import type { Schemas } from "@lithium/api-client";
import { toast } from "vue-sonner";

/** Add a person, or edit one: photo, name, email, role, libraries, PIN, password reset. */
const props = defineProps<{ user?: Schemas["User"] }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ saved: [] }>();
const api = useApi();
const { user: me } = useSession();
const { libraries, loaded, refresh } = useLibraries();

const form = reactive({
  display_name: "",
  username: "",
  email: "",
  password: "",
  pin: "",
  role: "user" as "user" | "admin",
  library_ids: [] as number[],
});
const avatarUrl = ref<string | null>(null);
const error = ref("");
const saving = ref(false);
const isOwner = computed(() => props.user?.role === "owner");
/** People from another server have no password, email or PIN here and always just watch. */
const isRemote = computed(() => props.user?.kind === "remote");
const canChangeRole = computed(
  () => !isOwner.value && !isRemote.value && props.user?.id !== me.value?.id,
);
const watches = computed(() =>
  props.user
    ? props.user.role === "user" &&
      (!canChangeRole.value || form.role === "user")
    : form.role === "user",
);

// Immediate: the edit dialog is mounted already open.
watch(
  open,
  async (isOpen) => {
    if (!isOpen) return;
    error.value = "";
    if (!loaded.value) await refresh();
    const u = props.user;
    Object.assign(form, {
      display_name: u?.display_name ?? "",
      username: u?.username ?? "",
      email: u?.email ?? "",
      password: "",
      pin: "",
      role: u?.role === "admin" ? "admin" : "user",
      library_ids: u ? [] : libraries.value.map((l) => l.id),
    });
    avatarUrl.value = u?.avatar_url ?? null;
    if (u?.role === "user") {
      form.library_ids = (
        await unwrap(
          api.GET("/api/v1/users/{id}/libraries", {
            params: { path: { id: u.id } },
          }),
        )
      ).library_ids;
    }
  },
  { immediate: true },
);

async function avatarChanged() {
  if (!props.user) return;
  avatarUrl.value =
    (
      await unwrap(
        api.GET("/api/v1/users/{id}", {
          params: { path: { id: props.user.id } },
        }),
      )
    ).avatar_url ?? null;
  emit("saved");
}

async function save() {
  saving.value = true;
  error.value = "";
  try {
    let id: number;
    if (props.user) {
      id = props.user.id;
      await unwrap(
        api.PATCH("/api/v1/users/{id}", {
          params: { path: { id } },
          body: {
            display_name: form.display_name,
            role: canChangeRole.value ? form.role : undefined,
            password: form.password || undefined,
            email: isRemote.value ? undefined : form.email,
            pin: form.pin || undefined,
          },
        }),
      );
    } else {
      id = (
        await unwrap(
          api.POST("/api/v1/users", {
            body: {
              display_name: form.display_name,
              username: form.username,
              password: form.password,
              role: form.role,
            },
          }),
        )
      ).id;
      if (form.email || form.pin) {
        await unwrap(
          api.PATCH("/api/v1/users/{id}", {
            params: { path: { id } },
            body: {
              email: form.email || undefined,
              pin: form.pin || undefined,
            },
          }),
        );
      }
    }
    const role =
      props.user && !canChangeRole.value ? props.user.role : form.role;
    if (role === "user") {
      await unwrap(
        api.PUT("/api/v1/users/{id}/libraries", {
          params: { path: { id } },
          body: { library_ids: form.library_ids },
        }),
      );
    }
    toast.success(
      props.user
        ? form.password
          ? "Saved. They’ll need to sign in again with the new password."
          : "Saved."
        : `${form.display_name} can now sign in as “${form.username}”.`,
    );
    emit("saved");
    open.value = false;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[90dvh] overflow-y-auto p-8 sm:max-w-lg">
      <DialogHeader>
        <DialogTitle class="text-xl">{{
          user ? `Edit ${user.display_name}` : "Add a person"
        }}</DialogTitle>
        <DialogDescription>
          {{
            isRemote
              ? `${user?.display_name} signs in on ${user?.home_name}. You can change the name shown here and what they see.`
              : user
                ? "Change their details, what they can do, or their password."
                : "They’ll sign in with this username and password."
          }}
        </DialogDescription>
      </DialogHeader>
      <form
        id="user-form"
        class="flex flex-col gap-5 py-2"
        @submit.prevent="save"
      >
        <AvatarPicker
          v-if="user"
          :name="user.display_name"
          :seed="user.uid"
          :url="avatarUrl"
          :endpoint="`/api/v1/users/${user.id}/avatar`"
          @changed="avatarChanged"
        />
        <div class="flex flex-col gap-2">
          <Label for="user-name">Name</Label>
          <Input
            id="user-name"
            v-model="form.display_name"
            required
            maxlength="100"
            class="h-11"
          />
        </div>
        <div v-if="!user" class="flex flex-col gap-2">
          <Label for="user-username">Username</Label>
          <Input
            id="user-username"
            v-model="form.username"
            required
            pattern="[A-Za-z0-9._\-]{1,64}"
            title="Letters, digits, dots, dashes or underscores"
            autocomplete="off"
            class="h-11"
          />
        </div>
        <div v-if="!isRemote" class="flex flex-col gap-2">
          <Label for="user-email"
            >Email
            <span class="font-normal text-muted-foreground"
              >(optional)</span
            ></Label
          >
          <Input
            id="user-email"
            v-model="form.email"
            type="email"
            maxlength="254"
            autocomplete="off"
            class="h-11"
          />
        </div>
        <div v-if="!isRemote" class="flex flex-col gap-2">
          <Label for="user-password">{{
            user ? "New password (optional)" : "Password"
          }}</Label>
          <Input
            id="user-password"
            v-model="form.password"
            type="password"
            :required="!user"
            minlength="8"
            autocomplete="new-password"
            class="h-11"
          />
        </div>
        <fieldset v-if="canChangeRole" class="flex flex-col gap-2">
          <legend class="mb-2 text-sm font-medium">What they can do</legend>
          <label
            class="flex cursor-pointer items-start gap-3 rounded-md border p-4"
            :class="{ 'border-primary': form.role === 'user' }"
          >
            <input
              v-model="form.role"
              type="radio"
              value="user"
              class="mt-1 accent-[var(--primary)]"
            />
            <span
              ><span class="font-medium">Watch</span
              ><span class="block text-sm text-muted-foreground"
                >Sees the libraries you pick below.</span
              ></span
            >
          </label>
          <label
            class="flex cursor-pointer items-start gap-3 rounded-md border p-4"
            :class="{ 'border-primary': form.role === 'admin' }"
          >
            <input
              v-model="form.role"
              type="radio"
              value="admin"
              class="mt-1 accent-[var(--primary)]"
            />
            <span
              ><span class="font-medium">Manage</span
              ><span class="block text-sm text-muted-foreground"
                >Sees everything and can manage the server, libraries and
                people.</span
              ></span
            >
          </label>
        </fieldset>
        <fieldset v-if="watches" class="flex flex-col gap-1">
          <legend class="mb-2 text-sm font-medium">
            Libraries they can see
          </legend>
          <p v-if="!libraries.length" class="text-sm text-muted-foreground">
            No libraries yet.
          </p>
          <label
            v-for="library in libraries"
            :key="library.id"
            class="flex cursor-pointer items-center gap-3 rounded-md px-1 py-2"
          >
            <input
              v-model="form.library_ids"
              type="checkbox"
              :value="library.id"
              class="size-4 accent-[var(--primary)]"
            />
            {{ library.name }}
          </label>
        </fieldset>
        <div v-if="!isRemote" class="flex flex-col gap-2">
          <Label for="user-pin">{{
            user?.has_pin
              ? "New PIN for shared screens (optional)"
              : "PIN for shared screens (optional)"
          }}</Label>
          <Input
            id="user-pin"
            v-model="form.pin"
            type="password"
            inputmode="numeric"
            pattern="[0-9]{4,8}"
            title="4 to 8 digits"
            autocomplete="off"
            class="h-11 w-48"
          />
          <p class="text-sm text-muted-foreground">
            Lets them switch to their profile on the living-room TV with this
            PIN.
          </p>
        </div>
      </form>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <DialogFooter>
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button type="submit" form="user-form" :disabled="saving">{{
          user ? "Save" : "Add person"
        }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
