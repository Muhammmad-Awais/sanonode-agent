import { useState, useEffect, useRef } from 'react'
import { Container, Card, Nav, Row, Col } from 'react-bootstrap'
import { PageHeader, Icon } from '/src/components/sn' 
import { Camera } from 'react-feather' 

export default function Profile() {
  useEffect(() => {
    document.title = 'My Profile - SanoNode Healthcare';
  }, [])

  const [activeTab, setActiveTab] = useState('personal')
  const fileInputRef = useRef(null) 

  return (
    <div className="sn-page sn-prov">
      
      {/* Page Header */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4">
        <div>
          <h1 className="fs-3 fw-bold mb-1" style={{ color: 'var(--brand-primary-text, #004d40)' }}>
            My Profile
          </h1>
          <p className="text-secondary mb-0">
            Manage your personal details, password, practice access and appearance.
          </p>
        </div>
      </div>

      <Container fluid className="px-0">
        <Row className="g-4">
          
          {/* LEFT SIDEBAR */}
          <Col lg={4} md={12}>
            {/* FIX 1: Card aur Card.Body ko alag lines mein likha */}
            <Card className="border" style={{ boxShadow: 'none', borderColor: '#e2e8f0', borderRadius: '16px' }}>
              <Card.Body className="p-4 text-center d-flex flex-column align-items-center">
                
                {/* Avatar Section */}
                <div className="position-relative mb-3">
                  <div 
                    className="rounded-circle d-flex align-items-center justify-content-center text-white"
                    style={{ 
                      width: '100px', 
                      height: '100px', 
                      background: '#E65525', 
                      fontSize: '36px',
                      fontWeight: 'bold',
                      letterSpacing: '1px'
                    }}
                  >
                    AW
                  </div>
                  
                  {/* FIX 2: Camera icon par onClick lagaya aur cursor pointer diya */}
                  <div 
                    onClick={() => fileInputRef.current.click()}
                    className="position-absolute bg-white rounded-circle d-flex align-items-center justify-content-center"
                    style={{ 
                      width: '32px', 
                      height: '32px', 
                      bottom: '0', 
                      right: '-5px', 
                      cursor: 'pointer',
                      border: '2px solid white',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
                    }}
                  >
                    <Camera size={16} className="text-danger" />
                  </div>

                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    style={{ display: 'none' }} 
                    accept="image/*"
                  />
                </div>

                {/* Name & Info */}
                <h4 className="fw-bold mb-1" style={{ color: '#1e293b', fontSize: '18px' }}>Awais Waheed</h4>
                <p className="mb-3" style={{ fontSize: '13px', color: '#64748b' }}>@awais11 · User #2</p>

                {/* Badges */}
                <div className="d-flex flex-wrap justify-content-center gap-2 mb-4">
                  <span className="rounded-pill" style={{ background: '#e6f4ea', color: '#0f5132', fontSize: '11px', padding: '4px 10px', fontWeight: 600 }}>
                    <span className="me-1" style={{ fontSize: '14px', lineHeight: 1 }}>•</span> Active
                  </span>
                  <span className="rounded-pill" style={{ background: '#e0f2fe', color: '#0284c7', fontSize: '11px', padding: '4px 10px', fontWeight: 600 }}>
                    Admin
                  </span>
                  <span className="rounded-pill" style={{ background: '#f1f5f9', color: '#475569', fontSize: '11px', padding: '4px 10px', fontWeight: 600 }}>
                    Doctor-shafat
                  </span>
                </div>

                <hr className="w-100 text-muted opacity-25 my-2" />

                {/* Menu Items */}
                <Nav className="flex-column gap-2 w-100 text-start mt-2">
                  {[
                    { id: 'personal', label: 'Personal info' },
                    { id: 'password', label: 'Password' },
                    { id: 'practice', label: 'Practice access' },
                    { id: 'appearance', label: 'Appearance' },
                    { id: 'sessions', label: 'Sessions' }
                  ].map((tab) => {
                    const isActive = activeTab === tab.id
                    return (
                      <Nav.Item key={tab.id}>
                        <Nav.Link 
                          onClick={() => setActiveTab(tab.id)}
                          className="d-flex align-items-center gap-3 px-3 py-2 rounded-2"
                          style={{ 
                            background: isActive ? '#e6f4ea' : 'transparent',
                            color: isActive ? '#0f5132' : '#64748b',
                            cursor: 'pointer',
                            fontSize: '14px',
                            fontWeight: isActive ? '700' : '500',
                            border: 'none'
                          }}
                        >
                          <div 
                            className="d-flex align-items-center justify-content-center rounded-circle" 
                            style={{ 
                              width: '8px', 
                              height: '8px', 
                              background: isActive ? '#E65525' : '#cbd5e1' 
                            }}
                          ></div>
                          {tab.label}
                        </Nav.Link>
                      </Nav.Item>
                    )
                  })}
                </Nav>

              </Card.Body>
            </Card>
          </Col>

          {/* RIGHT SIDE PLACEHOLDER */}
          <Col lg={8} md={12}>
            <Card className="border rounded-3 h-100 d-flex align-items-center justify-content-center" style={{ boxShadow: 'none', borderColor: '#e2e8f0' }}>
              <p className="text-muted text-center mb-0">Right side content will go here.</p>
            </Card>
          </Col>

        </Row>
      </Container>
    </div>
  )
}