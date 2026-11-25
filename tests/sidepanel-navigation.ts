import type { Page } from "@playwright/test";

export const panelButton = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

export async function openWorkspace(page: Page, name: "Fill" | "Saved info") {
  while (await panelButton(page, "Back").isVisible())
    await panelButton(page, "Back").click();
  await panelButton(page, name).click();
}

export async function openSavedInfo(page: Page, ...path: string[]) {
  await openWorkspace(page, "Saved info");
  for (const step of path) await panelButton(page, step).click();
}

export async function startNewCheck(page: Page) {
  const actions = panelButton(page, "Task actions");
  if (await actions.isVisible()) {
    await actions.click();
    await panelButton(page, "Start over").click();
  } else {
    await panelButton(page, "Check this page").click();
  }
}
