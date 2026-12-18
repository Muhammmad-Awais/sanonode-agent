# Goals Module

Welcome to the Goals Module! This module helps you set, track, and manage your goals.

## Project Structure

```
src/views/Goals/
├── index.jsx    — module ki screens aur interactions
├── data.js      — goal templates aur options
├── goals.css    — styling
└── README.md    — project mein route add karne ki instructions
```

## Features

- **Dashboard Overview**: View all goals with stats and progress
- **Goal Management**: Add, edit, delete, and complete goals
- **Filtering**: Filter goals by status (All, Not Started, In Progress, Completed)
- **Goal Templates**: Quick goal creation from predefined templates
- **Progress Tracking**: Track goal progress with visual progress bars
- **Goal Stats**: See total, completed, and in-progress goals at a glance
- **Categories & Priorities**: Organize goals by category and priority level

## Categories Available

- Personal
- Professional
- Health
- Learning
- Financial
- Relationship

## Priority Levels

- Low
- Medium
- High
- Urgent

## Status Options

- Not Started
- In Progress
- Completed
- On Hold

## How to Add This Module to Your Routes

### Step 1: Create the Route File

Create a file at `src/routes/_app.goals.jsx` with the following content:

```jsx
/**
 * _app.goals.jsx
 * ============================================================================
 * Goal route handler
 * ============================================================================
 */
import { createFileRoute } from '@tanstack/react-router'
import GoalsOverview from '/src/views/Goals'

export const Route = createFileRoute('/_app/goals')({
  component: GoalsOverview
})
```

### Step 2: Update Navigation Menu

Open `src/layout/Sidebar/SidebarMenu.jsx` and add the Goals option to the sidebar:

```jsx
// Inside the Settings children array, add:
{
  name: 'Goals',
  icon: <Icons.Target />,
  path: '/goals',
},
```

### Step 3: Regenerate Routes

After adding the route file, regenerate the route tree:

```bash
npm run dev
```

This will automatically update `src/routeTree.gen.ts`.

### Step 4: Verify

You should now see:
1. ✅ **Goals** option in the Settings submenu in the sidebar
2. ✅ **Goals** module accessible at `/goals`
3. ✅ Goals functionality working with dashboard stats, progress bars, and filtering

## Usage

### Adding a New Goal

1. Click "Add Goal" button in the toolbar
2. Fill in the required fields:
   - Goal Title
   - Goal Code
   - Description
   - Category
   - Priority
   - Status (optional)
   - Assignee (optional)
   - Start Date & Due Date (optional)
3. Click "Add Goal" to save

### Filtering Goals

- Click on "All Goals", "Not Started", "In Progress", or "Completed" to filter goals

### Viewing Goal Details

- Click the eye icon on any goal card to view full details

### Editing Goals

- Click the edit icon on any goal card to edit goal details

### Completing Goals

- Click the check circle icon to mark a goal as complete
- Progress will auto-update to 100%

### Deleting Goals

- Click the trash icon to delete a goal (confirmation required)

## Data Persistence

Goals data is stored in the browser's sessionStorage, so:
- Data persists for the duration of the session
- Data is cleared when the browser window is closed or refreshed

## Customization

You can customize the Goals module by modifying:
- `data.js`: Add new categories, priorities, templates, or sample data
- `goals.css`: Change the styling and colors
- `index.jsx`: Add new features or modify existing functionality

## Tips

- Use goal templates for quick goal creation
- Set clear deadlines for each goal
- Break large goals into smaller milestones
- Update progress regularly
- Celebrate when goals are completed! 🎉

## Troubleshooting

### Routes not appearing in the sidebar

Ensure:
1. ✅ Route file `src/routes/_app.goals.jsx` exists
2. ✅ Sidebar menu has the Goals entry
3. ✅ Run `npm run dev` after file changes to regenerate routes
4. ✅ Check browser console for errors

### Goals not displaying

Check:
1. ✅ Browser console for errors
2. ✅ sessionStorage has data (or reload page)
3. ✅ CSS file is properly linked
4. ✅ Data structure in `data.js` is correct

## Support

If you encounter any issues, please check:
- Browser console for error messages
- Verify file paths and imports
- Ensure TanStack Router is properly configured
- Check that Bootstrap and react-responsive-carousel are installed

Enjoy managing your goals! 🚀