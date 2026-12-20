import type { Meta, StoryObj } from "@nuxtjs/storybook";
import BuildTable from "~/components/BuildTable.vue";
import type { Build, Project } from "~/lib/auth";

const project: Project = {
  id: "project-example",
  name: "Spectra",
  createdAt: "2026-12-01T10:00:00.000Z",
};

const builds: Build[] = [
  {
    id: "build-changed",
    projectId: project.id,
    repository: "jojomatik/spectra",
    commit: "a1b2c3d4e5f6",
    branch: "feature/review-screen",
    baseBranch: "main",
    defaultBranch: "main",
    pullRequest: 42,
    status: "changed",
    changeStatus: "changed",
    createdAt: "2026-12-18T12:30:00.000Z",
  },
  {
    id: "build-approved",
    projectId: project.id,
    repository: "jojomatik/spectra",
    commit: "b2c3d4e5f6a1",
    branch: "main",
    baseBranch: "main",
    defaultBranch: "main",
    pullRequest: null,
    status: "approved",
    changeStatus: "unchanged",
    createdAt: "2026-12-17T09:15:00.000Z",
  },
];

const meta: Meta<typeof BuildTable> = {
  title: "Spectra/Build activity",
  component: BuildTable,
  decorators: [
    (story) => ({
      components: { story },
      template:
        '<div style="max-width: 1500px; margin: 32px auto; padding: 0 42px"><story /></div>',
    }),
  ],
  args: {
    builds,
    projects: [project],
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const RecentBuilds: Story = {};

export const Empty: Story = {
  args: { builds: [], projects: [project] },
};
