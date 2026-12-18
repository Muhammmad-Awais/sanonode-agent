// Example draft data for a host application's development/test environment.
// This is data only: importing it does not call a hook or create a server form.
const testForm = {
  name: 'Multi-column layout test',
  description: 'Examples of one, two, and three columns.',
  status: 'Draft',
  fields: [
    {
      id: 'row-one', type: 'multiColumnRow', label: 'One column', key: 'row-one', columnCount: 1,
      children: [{ id: 'one-name', type: 'shortText', label: 'Name', key: 'one-name', required: true }]
    },
    {
      id: 'row-two', type: 'multiColumnRow', label: 'Two columns', key: 'row-two', columnCount: 2,
      children: [
        { id: 'two-email', type: 'email', label: 'Email', key: 'two-email' },
        { id: 'two-phone', type: 'phone', label: 'Phone', key: 'two-phone' }
      ]
    },
    {
      id: 'row-three', type: 'multiColumnRow', label: 'Three columns', key: 'row-three', columnCount: 3,
      children: [
        { id: 'three-dob', type: 'date', label: 'Date of birth', key: 'three-dob' },
        { id: 'three-age', type: 'number', label: 'Age', key: 'three-age' },
        { id: 'three-choice', type: 'dropdown', label: 'Preferred contact', key: 'three-choice', options: ['Email', 'Phone'] }
      ]
    }
  ]
}

export default testForm
