from playwright.sync_api import sync_playwright
import os
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROME","/usr/bin/chromium"),args=['--no-sandbox'])
    for width in [1280,390,320]:
        page=browser.new_page(viewport=dict(width=width,height=900))
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_default_timeout(3000)
        page.goto('http://127.0.0.1:4123/')
        page.wait_for_selector('.part')
        page.screenshot(path='/tmp/page%d.png'%width)
        def fits():
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        fits()
        page.click('.quick button:nth-child(2)')
        assert page.locator('.part').count()==5
        page.check('[value="6205DDU"]')
        page.check('[value="6205DDUC3"]')
        page.click('#compare')
        assert page.locator('.diff').count()==1
        page.locator('dialog .add').first.click()
        page.fill('[data-index]', '7')
        page.fill('#notes','RFQ "notes", Hyderabad')
        page.locator('summary').first.click()
        page.fill('#bulk','NSK 6205DDU\t2\nP553000\t3')
        page.click('#import')
        assert page.input_value('[data-index="0"]')=='9'
        page.locator('summary').last.click()
        for i,v in enumerate(['7','12.10','1','0','10']):
            page.fill('#cost%d'%i,v)
        assert '95.70' in page.inner_text('#total')
        page.click('#close')
        page.reload()
        page.click('#openList')
        page.click('#draft')
        assert 'Qty 9' in page.input_value('#preview')
        page.click('#back')
        with page.expect_download() as d:
            page.click('#export')
        assert 'RFQ ""notes""' in d.value.path().read_text()
        page.click('#close')
        page.fill('#q','P553000')
        page.click('#other')
        page.wait_for_selector('#feed:text("No live feed")')
        fits()
        page.click('#local')
        page.fill('#q','<img src=x onerror=alert(1)>')
        page.click('.add')
        page.click('#openList')
        assert page.locator('img').count()==0
        assert not errors,errors
        print(width,'PASS')
        page.close()
