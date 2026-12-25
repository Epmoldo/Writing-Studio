import Dexie from "dexie";

export const writingDb = new Dexie("WritingStudioDB");
writingDb.version(1).stores({
  projects: "++id, name, createdAt, updatedAt",
  pages: "++id, projectId, title, createdAt, updatedAt"
});

// A standalone page lets someone start writing immediately without creating a project.
export async function ensureWritingStarter() {
  const [projects, pages] = await Promise.all([
    writingDb.projects.toArray(),
    writingDb.pages.toArray()
  ]);

  // Safely convert the original automatically-created blank "My writing" starter
  // into a standalone page, without touching projects that contain user writing.
  const legacyStarter = projects.length === 1 && pages.length === 1
    ? projects.find((project) => {
    if (project.name !== "My writing") return false;
    const projectPages = pages.filter((page) => page.projectId === project.id);
    return projectPages.length === 1 &&
      projectPages[0].title === "Untitled page" &&
      !String(projectPages[0].content || "").trim() &&
      projectPages[0].createdAt === project.createdAt;
  })
    : null;

  if (legacyStarter) {
    const starterPage = pages.find((page) => page.projectId === legacyStarter.id);
    await writingDb.pages.update(starterPage.id, { projectId: null, updatedAt: Date.now() });
    await writingDb.projects.delete(legacyStarter.id);
  }

  // Do not create or automatically open a standalone blank page.
  // The editor starts in its empty state until the user chooses a page or project.
}
