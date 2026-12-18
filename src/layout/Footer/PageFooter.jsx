import React from 'react';
import { Container } from 'react-bootstrap';

const PageFooter = () => {
    return (
        <div className="hk-footer" style={{ padding: 0 }}>
            <Container
                as="footer"
                className="footer"
                style={{
                    minHeight: '64px',
                    display: 'flex',
                    alignItems: 'center',
                    paddingTop: '10px',
                    paddingBottom: '10px',
                }}
            >
                <div>
                    <p
                        className="footer-text"
                        style={{ margin: 0, fontSize: '13px', color: '#71827d' }}
                    >
                        SanoNode © {new Date().getFullYear()}
                        <span style={{ margin: '0 10px', color: '#d0dbd6' }}>
                            |
                        </span>
                        <a
                            href="https://devforhealth.com/"
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                                color: '#167f72',
                                fontWeight: 600,
                                textDecoration: 'none',
                            }}
                        >
                            Devforhealth
                        </a>
                    </p>
                    <p
                        style={{
                            margin: '3px 0 0',
                            fontSize: '11px',
                            color: '#95a39e',
                        }}
                    >
                        Making healthcare simpler, together.
                    </p>
                </div>
            </Container>
        </div>
    );
};

export default PageFooter;