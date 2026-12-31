const settings = document.querySelector("#settings");
const nameForm = document.querySelector("#name-form");
const nameStatus = document.querySelector("#name-status");
const passwordForm = document.querySelector("#password-form");
const passwordStatus = document.querySelector("#password-status");

document.querySelector("#open-settings").addEventListener("click", () => {
  document.querySelector("#edit-name").value = myProfile.display_name;
  document.querySelector("#edit-username").value = myProfile.username;
  nameStatus.textContent = "";
  passwordStatus.textContent = "";
  settings.showModal();
});

document.querySelector("#close-settings").addEventListener("click", () => settings.close());
settings.addEventListener("close", () => passwordForm.reset());

// ---------- Name and link ----------

nameForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  nameStatus.textContent = "Saving...";
  const { data: { session } } = await db.auth.getSession();
  const { error } = await db.from("profiles").update({
    display_name: document.querySelector("#edit-name").value.trim(),
    username: document.querySelector("#edit-username").value.trim(),
  }).eq("user_id", session.user.id);

  if (error) {
    nameStatus.textContent = error.code === "23505"
      ? "That link name is taken. Try another one."
      : "Couldn't save that: " + error.message;
    return;
  }
  nameStatus.textContent = "Saved ✓";
  openLibrary(); // show the new name and link
});

// ---------- Password ----------

passwordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const oldPassword = document.querySelector("#old-password").value;
  const newPassword = document.querySelector("#new-password").value;

  if (newPassword !== document.querySelector("#new-password-2").value) {
    passwordStatus.textContent = "The new passwords don't match.";
    return;
  }
  passwordStatus.textContent = "Saving...";

  // Check the current password first, in case someone left the page open
  const { data: { session } } = await db.auth.getSession();
  const check = await db.auth.signInWithPassword({
    email: session.user.email,
    password: oldPassword,
  });
  if (check.error) {
    passwordStatus.textContent = check.error.code === "invalid_credentials"
      ? "Your current password is wrong."
      : "Couldn't check your password: " + check.error.message;
    return;
  }

  const { error } = await db.auth.updateUser({ password: newPassword });
  if (error) {
    passwordStatus.textContent = "Couldn't change it: " + error.message;
    return;
  }
  passwordForm.reset();
  passwordStatus.textContent = "Password changed ✓";
});
