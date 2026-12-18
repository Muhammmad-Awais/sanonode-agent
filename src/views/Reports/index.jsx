import React from 'react'
import { PageHeader } from '../../components/sn'
import './Reports.css'

export default function ReportsHome() {
  return (
    <div className="sn-page">
      <PageHeader title="Reports" />
      <div className="sn-card p-5 mt-4 text-center">
        <h3>Reports Dashboard</h3>
        <p className="text-muted">Sidebar se kisi bhi report (jaise Clinical Notes) ko select karein.</p>
      </div>
    </div>
  )
}