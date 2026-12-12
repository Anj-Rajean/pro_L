import { expect, test } from "@playwright/test";

test("une tâche reste enregistrée après rechargement", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Nouvelle tâche").fill("Lire le guide");
  await page.getByRole("button", { name: "Ajouter" }).click();
  await page.getByRole("checkbox", { name: "Lire le guide" }).click();
  await expect(page.getByRole("status")).toContainText("1 sur 1");
  await page.reload();
  await expect(page.getByRole("checkbox")).toBeChecked();
  await page.getByRole("button", { name: "À faire" }).click();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Terminées" }).click();
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByLabel("Modifier Lire le guide").click();
  await page.getByLabel("Modifier le titre").fill("Tester le formulaire");
  await page.getByLabel("Enregistrer").click();
  await expect(page.getByText("Tester le formulaire")).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(360);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByLabel("Supprimer Tester le formulaire").click();
  await expect(page.getByText("Ajoutez votre première tâche.")).toBeVisible();
});
