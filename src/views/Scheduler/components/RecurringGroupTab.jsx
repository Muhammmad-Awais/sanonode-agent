export default function RecurringGroupTab({ onCreate }) {
  return (
    <div className='sched-tab-panel'>
      <section className='sched-card p-3'>
        <h5>Recurring appointments</h5>
        <p>Choose a patient, provider and first appointment, then set the frequency and number of visits.</p>
        {onCreate ? (
          <button type='button' className='btn btn-primary btn-sm' onClick={onCreate}>New recurring series</button>
        ) : <p>You do not have permission to create a series.</p>}
      </section>
      <section className='sched-card p-3'>
        <h5>Group scheduling</h5>
        <p className='mb-0'>Multi-patient bookings and series listing are not supported by the current scheduling API.</p>
      </section>
    </div>
  )
}
