import React from 'react';
import classNames from 'classnames';
import { connect } from 'react-redux';
import PageFooter from '../../Footer/PageFooter';
import TopNav from '../../Header/TopNav';
import Sidebar from '../../Sidebar/Sidebar';
import { useChromeHidden } from '../../ChromeContext';

const LayoutClassic = ({ children, navCollapsed, topNavCollapsed, maximize }) => {
    const chromeHidden = useChromeHidden();

    return (
        <div
            className={classNames("hk-wrapper", { "hk__email__backdrop": maximize })}
            data-layout="vertical"
            data-layout-style={navCollapsed ? "collapsed" : "default"}
            data-navbar-style={topNavCollapsed ? "collapsed" : ""}
            data-menu="light"
            data-footer="simple"
            data-hover={navCollapsed ? "active" : ""}
            data-chrome-hidden={chromeHidden ? "true" : "false"}
        >
            {/* Top Navbar */}
            {!chromeHidden && <TopNav />}
            {/* Vertical Nav */}
            {!chromeHidden && <Sidebar />}
            <div className={classNames("hk-pg-wrapper", { "np-fullscreen": chromeHidden })}>
                {children}
                {!chromeHidden && <PageFooter />}
            </div>
        </div>
    )
}

const mapStateToProps = ({ theme, emailReducer }) => {
    const { navCollapsed, topNavCollapsed } = theme;
    const { maximize } = emailReducer
    return { navCollapsed, topNavCollapsed, maximize }
};

export default connect(mapStateToProps)(LayoutClassic)